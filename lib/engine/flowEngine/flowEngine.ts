import 'server-only';

import type { FlowData } from '@/types/flow';
import { db } from '../../db/app';
import { NodeRow } from '../../db/rows';
import type { HostWebhookEvent } from '../ports/gitHost';
import type { ChainRole } from '../nodes/shared/types/chainRole';
import type { FlowCtx } from '../nodes/shared/runContext/types/flowContext';
import { nodeRegistry } from '../nodes/registry';
import { parseRow } from '@/lib/db/ormRowHelpers';
import '../nodes/declarativeBootstrap';
import { templateStore, type TemplateGraph } from '../templates/templateStore';
import { appLayerConfig, mergeConfigLayers } from '../templates/nodeConfig';
import { type SdlcChain } from '../nodes/chains/sdlcChain';
import { createSdlcChain } from '../nodes/chains/utils/createSdlcChain';
import { NODE_STATUS, type EngineNodeStatus } from '../constants/nodeStatus';
import type { TransitionKey } from '../runtime/transitions/types/transitions';
import type { TriggerResult, TriggerSource } from '../runtime/triggers/types/triggerGateway';
import { EffectRegistry } from '../runtime/effects/effectRegistry';
import type { EffectCtx } from '../runtime/effects/types/nodeEffects';
import type { EffectLifecycle } from '../runtime/effects/constants/effectLifecycles';
import { registerRuntimeEffects } from './engineBoot';
import { engineParts, type EngineParts } from '../../composition/container';

import { ConflictError, NotFoundError, ValidationError } from '../../errors';
import { CommentIngestor } from '../runtime/commentIngestor';
import { StageRunner } from '../runtime/staging/stageRunner';
import { LoopIterationStore } from '../runtime/staging/loopIterationStore';
import { BgRunner } from '../runtime/bgRunner';
import { FlowFactory } from '../runtime/flowFactory';
import type { CreateFlowOptions } from '../runtime/types/flowFactory';
import { FlowReadModel } from '../runtime/flowReadModel';
import type { FlowListOptions } from '../runtime/flowReadModel/constants/flowListLimits';
import { WaitStore } from '../runtime/waits/waitStore';
import { FlowApprovalService } from '../flow/flowApprovalService';
import { FlowChatService } from '../flow/flowChatService';
import { FlowRetryService } from '../flow/flowRetryService';
import { FlowPlanStepService } from '../flow/flowPlanStepService';
import { FlowManualRunService } from '../flow/flowManualRunService';
import { PanelVerbService } from '../flow/panelVerbService';
import { FlowCancelService } from '../flow/flowCancelService';
import { FlowFinishService } from '../flow/flowFinishService';
import { JobQueue } from '../runtime/jobs/jobQueue';
import { JOB_KIND } from '../runtime/jobs/constants/jobVocabulary';
import { flowStartDedupKey } from '../runtime/jobs/utils/jobDedupKeys';

/** FlowEngine — the composition root of the flow cluster and its read-model delegation surface (target-architecture §12: after steps 02–07 the facade is composition + delegation only — approvals/chat/retry live in `flow/`, staging in `runtime/staging/`, the chain in `nodes/chains/`, the effect layer in `runtime/effects/`). Every `nodes.status` write goes through the transition authority (step 02, Invariant 1); every trigger claims through the gateway (step 06, Invariant 11); everything that happens after a stage/approval finishes dispatches through the effect registry (step 07, Invariant 8). Must never: grow chain logic back in — a new concern registers into the layer that owns it. */
export class FlowEngine {
  private readonly parts: EngineParts;
  /** the fire-and-forget runner (see BgRunner) */
  private readonly bgr: BgRunner;
  /** the SDLC builtin chain (the MR-create effect / panel stage entries) */
  readonly chain: SdlcChain;
  /** the effect/join layer (step 07, Invariant 8) — what happens after a stage/child/approval finishes, registered at this engine's boot */
  readonly effects: EffectRegistry;
  private readonly waits: WaitStore;
  private readonly stages: StageRunner;
  private readonly readModel: FlowReadModel;
  private readonly factory: FlowFactory;
  private readonly comments: CommentIngestor;
  /** the user-approval paths (the action route drives them directly) */
  readonly approvals: FlowApprovalService;
  /** the chat paths (the chat route drives them directly) */
  readonly chats: FlowChatService;
  /** the retry paths (the action route drives them directly) */
  readonly retries: FlowRetryService;
  /** the plan-checklist editing (the action route drives it directly) */
  readonly planStepEdits: FlowPlanStepService;
  /** the panel's direct verb door (the action route drives it directly) */
  readonly panelVerbs: PanelVerbService;
  /** the node-cancel path (the action route drives it directly) */
  private readonly cancelService: FlowCancelService;
  /** the manual Mark-finished path (the action route drives it directly) */
  readonly finishes: FlowFinishService;
  private readonly manualRuns: FlowManualRunService;

  /** The comment ingestion surface (the poller's comment sweep drives it). */
  get ingest(): CommentIngestor {
    return this.comments;
  }

  /** Engine parts are constructor-injected from the composition root (Q9). */
  constructor(parts: EngineParts = engineParts) {
    this.parts = parts;
    this.bgr = new BgRunner(parts, flowId => this.touch(flowId));
    // step 04: the authority's contract seam resolves defs through this engine
    parts.transitions.bindOutcomeContracts({ defOf: (flowId, nodeKey) => this.defOf(flowId, nodeKey) });
    this.waits = new WaitStore(this, parts.events);
    // the effect layer (step 07, Invariant 8): the SDLC chain and the
    // declarative node kinds register their post-finish effects at this boot
    // point — one registry per engine instance, so tests constructing their
    // own engine get their own dispatch scope. The boot wiring lives in
    // engineBoot.ts (the composition root stays under its shrink-only arch
    // ceiling); the wiring order there IS the dispatch order and the registry
    // snapshot tests pin it.
    this.effects = new EffectRegistry();
    this.stages = new StageRunner(
      this,
      this.waits,
      parts.events,
      this.effects,
      parts.contracts,
      undefined,
      new LoopIterationStore(parts.nodeSupport)
    );
    this.readModel = new FlowReadModel(this.waits);
    this.factory = new FlowFactory(this, parts.nodeStore);
    this.comments = new CommentIngestor(this, this.waits);
    this.chain = createSdlcChain(this);
    registerRuntimeEffects(this.effects, this, this.chain, this.waits);
    this.approvals = new FlowApprovalService(this);
    this.chats = new FlowChatService(this);
    this.retries = new FlowRetryService(this);
    this.planStepEdits = new FlowPlanStepService(this);
    this.panelVerbs = new PanelVerbService(this);
    this.cancelService = new FlowCancelService(this);
    this.finishes = new FlowFinishService(this);
    this.manualRuns = new FlowManualRunService(this);
  }

  // ── creation (FlowFactory) ────────────────────────────────────────────────

  async create(taskId: string, repoUrl: string, name?: string, opts: CreateFlowOptions = {}): Promise<string> {
    return this.factory.create(taskId, repoUrl, name, opts);
  }

  // ── reads (FlowReadModel) ─────────────────────────────────────────────────

  async get(id: string): Promise<FlowData | null> {
    return this.readModel.get(id);
  }

  async list(opts?: FlowListOptions) {
    return this.readModel.list(opts);
  }

  async graph(flowId: string): Promise<TemplateGraph | null> {
    return this.readModel.graph(flowId);
  }

  async ctx(flowId: string): Promise<FlowCtx> {
    return this.readModel.ctx(flowId);
  }

  /** The def for a node instance: built-ins by registry key, declarative kinds hydrate from their node_templates row. */
  async defOf(flowId: string, nodeKey: string) {
    return nodeRegistry.resolve(await this.readModel.defKeyOf(flowId, nodeKey), nodeKey);
  }

  /** The node instance's own config snapshot (nodes.config JSONB). */
  async flowNodeConfig(flowId: string, nodeKey: string): Promise<Record<string, unknown>> {
    return this.readModel.flowNodeConfig(flowId, nodeKey);
  }

  /** The node instance's recorded input blob (nodes.input JSONB) — the SDLC
   *  chain's mr-create named-branch passthrough reads it (C4). */
  async nodeInput(flowId: string, nodeKey: string): Promise<Record<string, unknown> | null> {
    return this.readModel.flowNodeInput(flowId, nodeKey);
  }

  /** Full config layer stack for a node instance: class ← app ← flow snapshot. */
  async nodeConfigFor(flowId: string, nodeKey: string): Promise<Record<string, unknown>> {
    return this.readModel.nodeConfigFor(flowId, nodeKey);
  }

  /** The node's central approval gate (the same policy `applyOutcome`
   *  consults — node-trigger-approval-split plan §3.1). */
  async requiresApproval(flowId: string, nodeKey: string): Promise<boolean> {
    return this.parts.nodeSupport.requiresApproval(flowId, nodeKey);
  }

  /** Instance keys of the flow's template nodes with the given def key. */
  async keysOfType(flowId: string, defKey: string): Promise<string[]> {
    return this.readModel.keysOfType(flowId, defKey);
  }

  /** Instance keys → first instance of a def key. */
  async firstKeyOfType(flowId: string, defKey: string): Promise<string | null> {
    return this.readModel.firstKeyOfType(flowId, defKey);
  }

  /** The instance key of the flow's node holding a chain role (§T3 metadata routing). */
  async keyOfRole(flowId: string, role: ChainRole): Promise<string | null> {
    return this.readModel.keyOfRole(flowId, role);
  }

  /** The latest artifact version a chain role's def published (§T3/F3). */
  async latestResourceArtifact<T>(flowId: string, role: ChainRole): Promise<T | undefined> {
    return this.readModel.latestResourceArtifact<T>(flowId, role);
  }

  /** The CI gate node (waits on the pipeline kind's event source). */
  async gateKey(flowId: string): Promise<string | null> {
    return this.readModel.gateKey(flowId);
  }

  /** Engine internals shared with the SDLC builtin-chain module — not a public API. */
  async nodeStatus(flowId: string, nodeKey: string): Promise<string | null> {
    return this.parts.nodeStore.statusOf(flowId, nodeKey);
  }

  /** flows.updated_at heartbeat — keeps an idle flow's list ordering fresh. */
  async touch(flowId: string): Promise<void> {
    // updateMany keeps the raw write's no-op-on-missing-row semantics
    await db.prisma.flow.updateMany({ where: { id: flowId }, data: { updatedAt: new Date() } });
  }

  // ── staging (StageRunner — runtime/staging/) ─────────────────────────────

  async advanceFrom(flowId: string, fromKey: string): Promise<void> {
    await this.stages.advanceFrom(flowId, fromKey);
  }

  /** the raw (unjournaled) edge walk (T06) — the sweep handler's door */
  advanceEdges = (flowId: string, fromKey: string): Promise<void> => this.stages.advanceEdges(flowId, fromKey);

  /** the post-terminal dispatch (step 07, Invariant 8): the registered lifecycle effects, falling through to the edge walk when nothing claims */
  postTerminal = (flowId: string, nodeKey: string): Promise<void> => this.stages.postTerminal(flowId, nodeKey);

  /** the raw (unjournaled) post-terminal dispatch (T06) — the sweep handler's door */
  runPostTerminal = (flowId: string, nodeKey: string, source?: TriggerSource): Promise<void> =>
    this.stages.runPostTerminal(flowId, nodeKey, source);

  /** the raw after-approval follow-on (T06) — the sweep handler re-drives
   *  it; {@link FlowApprovalService.approveNode} journals it */
  dispatchAfterApproval = (flowId: string, nodeKey: string): Promise<void> =>
    this.approvals.dispatchAfterApproval(flowId, nodeKey);

  /** the effect registry's dispatch door (step 07): true when a registered effect claimed the follow-on */
  runEffect = (lifecycle: EffectLifecycle, ctx: EffectCtx): Promise<boolean> => this.effects.run(lifecycle, ctx);

  joinSatisfied(flowId: string, g: TemplateGraph, key: string): Promise<boolean> {
    return this.stages.joinSatisfied(flowId, g, key);
  }

  /** Re-drive a `pending` node whose advance/start was lost (T07) — the
   *  reconciler's `pending` row; manual nodes are excluded inside. */
  startReadyPendingNode = (flowId: string, nodeKey: string): Promise<void> =>
    this.stages.startReadyPending(flowId, nodeKey);

  /** Any startable `pending` node with a satisfied join (T07) — the flow
   *  lifecycle authority's conditional pending fence. */
  hasStartablePendingNode(flowId: string): Promise<boolean> {
    return this.stages.hasStartablePendingNode(flowId);
  }

  /** The merged upstream outputs a declarative run inherits (see InputMaterializer). */
  inheritedInput(flowId: string, nodeKey: string, ctx: FlowCtx): Promise<Record<string, unknown>> {
    return this.stages.inheritedInput(flowId, nodeKey, ctx);
  }

  startNodeStage(
    flowId: string,
    nodeKey: string,
    opts: { rawInput?: unknown; rawPayload?: unknown; resumeWaiting?: boolean; source?: TriggerSource } = {}
  ): Promise<void> {
    return this.stages.startNodeStage(flowId, nodeKey, opts);
  }

  /** The validated def run (the staging cluster owns def execution + input materialization). */
  async runNode(flowId: string, nodeKey: string, rawInput: unknown, deliveryPayload?: unknown): Promise<string> {
    return this.stages.runNode(flowId, nodeKey, rawInput, deliveryPayload);
  }

  // ── waits (WaitStore — runtime/waits/) ────────────────────────────────────

  async startFromTemplate(templateId: string, payload: unknown, opts: { taskId?: string } = {}): Promise<string> {
    return this.factory.startFromTemplate(templateId, payload, opts);
  }

  /** The durable wait store (the worker's poller and the webhook resume drive it). */
  get waitsStore(): WaitStore {
    return this.waits;
  }

  // ── comments (CommentIngestor) ────────────────────────────────────────────

  async handleHostEvent(event: HostWebhookEvent): Promise<void> {
    await this.comments.handleHostEvent(event);
  }

  // ── transition authority delegates (Invariant 1) ──────────────────────────

  /** Keyed delegate to the authority's declared table; false when the from-set missed. */
  async setNodeStatus(
    flowId: string,
    nodeKey: string,
    key: TransitionKey,
    opts: { toStatus?: EngineNodeStatus; patch?: Record<string, unknown>; detail?: string; attemptId?: string | null } = {}
  ): Promise<boolean> {
    return this.parts.transitions.apply(flowId, nodeKey, key, opts);
  }

  /** Atomically claim a node for a background run (docs/coding-patterns §3.6). */
  async claimNode(flowId: string, nodeKey: string, key: TransitionKey): Promise<string> {
    const { attemptId } = await this.parts.transitions.claim(flowId, nodeKey, key);
    return attemptId;
  }

  /** The keyed transition for callers whose contract says the from-set MUST hold. */
  async applyOrThrow(
    flowId: string,
    nodeKey: string,
    key: TransitionKey,
    opts: { toStatus?: EngineNodeStatus; patch?: Record<string, unknown>; detail?: string } = {}
  ): Promise<void> {
    return this.parts.transitions.applyOrThrow(flowId, nodeKey, key, opts);
  }

  /** Fire-and-forget stage/step work (see BgRunner). `attemptId` is the
   *  claim's held token when the caller has it (T05 fence for stageError). */
  bg(flowId: string, nodeKey: string | null, fn: () => Promise<void>, attemptId?: string | null): void {
    this.bgr.run(flowId, nodeKey, fn, attemptId);
  }

  // ── deletion ──────────────────────────────────────────────────────────────

  /** Delete a flow tree (see FlowFactory.deleteFlow). */
  async delete(id: string): Promise<void> {
    await this.factory.deleteFlow(id);
  }

  // ── approvals (FlowApprovalService — flow/) ───────────────────────────────

  async emitLifecycle(
    flowId: string,
    nodeKey: string | null,
    message: string,
    data?: Record<string, unknown>
  ): Promise<void> {
    await this.parts.events.lifecycle(flowId, nodeKey, message, data);
  }

  async emitMrFailed(
    flowId: string,
    nodeKey: string | null,
    message: string,
    data?: Record<string, unknown>
  ): Promise<void> {
    await this.parts.events.mrFailed(flowId, nodeKey, message, data);
  }

  // ── the gateway doors (step 06, Invariant 11) ─────────────────────────────

  /** The instance keys of the flow's post-MR chain stages — folded into the claim UPDATE. */
  async chainKeys(flowId: string): Promise<string[]> {
    return templateStore.chainNodeKeys(flowId);
  }

  /** The gateway's claim door — every run-starting trigger loses its duplicates here. */
  claimTrigger(params: {
    flowId: string;
    nodeKey: string;
    source: TriggerSource;
    key: TransitionKey;
    chainKeys?: readonly string[];
  }): Promise<TriggerResult> {
    return this.parts.triggers.claimTrigger(params);
  }

  /** The gateway's approval-style door. `toStatus` rides the multi-target
   *  rows (the chat revert, the panel verb's status-preserving mirror). */
  transitionTrigger(params: {
    flowId: string;
    nodeKey: string;
    source: TriggerSource;
    key: TransitionKey;
    toStatus?: EngineNodeStatus;
  }): Promise<TriggerResult> {
    return this.parts.triggers.transitionTrigger(params);
  }

  /** Any chain stage `running` — the WaitStore's comments-debounce scheduling read. */
  async chainBusy(flowId: string): Promise<boolean> {
    const keys = await templateStore.chainNodeKeys(flowId);
    for (const key of keys) {
      if ((await this.nodeStatus(flowId, key)) === 'running') return true;
    }
    return false;
  }

  // ── manual run (FlowManualRunService — flow/) ─────────────────────────────

  async runNodeManual(
    flowId: string,
    nodeKey: string,
    opts: { prompt?: string; model?: string; input?: Record<string, unknown> } = {}
  ): Promise<TriggerResult> {
    return this.manualRuns.runNodeManual(flowId, nodeKey, opts);
  }

  /** Deploy-to-inspect preview (FlowManualRunService): sandbox up, node untouched. */
  async previewNodeSandbox(flowId: string, nodeKey: string): Promise<TriggerResult> {
    return this.manualRuns.previewNodeSandbox(flowId, nodeKey);
  }

  /** Tear down a preview sandbox (FlowManualRunService). */
  async teardownPreviewSandbox(flowId: string, nodeKey: string): Promise<void> {
    return this.manualRuns.teardownPreviewSandbox(flowId, nodeKey);
  }

  /** Update a node instance's config layer (nodes.config), merging per key.
   *  The snapshot configures the next supported run: `pending` (before the
   *  first run), `failed` (before retry), and `done` (before a supported
   *  re-run) accept edits; in-flight and approval-held states reject with a
   *  ConflictError. The edit touches THIS flow's snapshot only (the template's
   *  semantics are untouched) and the next run picks it up through the
   *  run-time `nodeConfig()` re-read. */
  async setNodeConfig(flowId: string, nodeKey: string, config: Record<string, unknown>): Promise<void> {
    const row = await db.prisma.node.findFirst({ where: { flowId, nodeKey } });
    const node = row ? parseRow(NodeRow, row, `node ${nodeKey} for flow ${flowId}`) : null;
    if (!node) throw new NotFoundError('node', nodeKey);
    if (node.status !== NODE_STATUS.PENDING && node.status !== NODE_STATUS.FAILED && node.status !== NODE_STATUS.DONE) {
      throw new ConflictError(
        `only a pending, failed, or done node can be reconfigured. ${nodeKey} is ${node.status}`
      );
    }
    if (!config || typeof config !== 'object' || Array.isArray(config)) {
      throw new ValidationError('config must be an object');
    }
    const def = await this.defOf(flowId, nodeKey);
    const snapshot = mergeConfigLayers(await this.flowNodeConfig(flowId, nodeKey), config);
    const effective = mergeConfigLayers(
      def.defaultConfig(),
      await appLayerConfig(await this.readModel.defKeyOf(flowId, nodeKey)),
      snapshot
    );
    try {
      def.parseRunConfig(effective);
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      throw new ValidationError(msg);
    }
    await this.parts.nodeSupport.setNode(node.id, { config: JSON.stringify(snapshot) });
    await this.parts.events.configUpdated(flowId, nodeKey, Object.keys(config));
    await this.touch(flowId);
  }

  // ── cancel (FlowCancelService — flow/) ────────────────────────────────────

  /** Stop an in-flight node: journal the cancel intent write-ahead (Invariant 7), then run the same CancelHandler the worker sweep's re-claim would (step 06 task 4). */
  async cancelNode(flowId: string, nodeKey: string): Promise<void> {
    await this.cancelService.cancel(flowId, nodeKey);
  }

  // ── finish (FlowFinishService — flow/) ────────────────────────────────────

  /** Mark a stale flow finished (flow-lifecycle plan §1.4): refuse live work, cascade-cancel the held nodes through the cancel journal, then stamp the manual verdict (`failed` when failed nodes exist at close time, else `done`). */
  async finish(flowId: string): Promise<void> {
    await this.finishes.finish(flowId);
  }

  // ── flow start ────────────────────────────────────────────────────────────

  /** The flow-start journal's queue (T06) — the start intent is persisted
   *  before the walk is dispatched, so a crashed/rejected start is
   *  re-driven by the sweep and finally surfaced as a failed job. */
  private readonly startJobs = new JobQueue();

  /** Start a flow's automatic nodes (auto-started flows — webhook/schedule deliveries and entry-position auto-start at creation, pipeline-external-watch.md J1): every node whose joins are already satisfied AND whose trigger type auto-starts (auto runs; an auto node carrying the approval gate runs to its hold). Manual nodes wait for the user; debounced nodes wait for their scheduler — except entry-position debounced-comments listeners, which arm their quiet window here (no upstream exists to arm them).
   *
   * T06: the intent is journaled (`flow_start` job) and the walk runs
   * under that job's claim in the background — a failure requeues with
   * backoff for the sweep's re-drive instead of rejecting into a `void`
   * caller and stranding entry nodes `pending` forever. */
  async start(flowId: string): Promise<void> {
    const dedupKey = flowStartDedupKey(flowId);
    const { id, deduplicated } = await this.startJobs.enqueue({
      kind: JOB_KIND.FLOW_START,
      flowId,
      dedupKey,
      payload: { flowId },
    });
    const jobId = deduplicated ? ((await this.startJobs.findIdByDedupKey(dedupKey)) ?? id) : id;
    this.bg(flowId, null, async () => {
      await this.startJobs.runClaimed(jobId, () => this.startNow(flowId));
    });
  }

  /** The raw entry walk (no journaling — the claimed `flow_start` job IS
   *  the journal; the sweep handler's door). Only still-`pending` entry
   *  nodes start, so a replay converges. */
  async startNow(flowId: string): Promise<void> {
    const g = await this.graph(flowId);
    if (!g) throw new Error('this flow has no template graph');
    for (const spec of g.nodes) {
      if (spec.trigger.type !== 'auto') continue;
      if (!(await this.joinSatisfied(flowId, g, spec.key))) continue;
      await this.startNodeStage(flowId, spec.key);
    }
    await this.waits.armEntryCommentWaits(flowId);
  }

  // ── recovery (the seam lives on RecoveryDriver since step 07) ─────────────

  /** The transition authority this engine writes through (engine-internal accessor — diagnostics and the test harness's transition-log assert). */
  get transitions() {
    return this.parts.transitions;
  }
}
