import 'server-only';

import type { z } from 'zod';
import { Prisma } from '@prisma/client';
import { db } from '../../../db/app';
import type { QueryExecutor } from '../../../db/database';
import { CommentRow, NodeRow } from '../../../db/rows';
import { ValidationError } from '../../../errors';
import {
  ARTIFACT_STATUS,
  COMMENT_STATUS,
  EVENT_KIND,
  RESOLVED_BY_AGENT,
  RUN_AGENT_REF,
} from '../../constants/vocabulary';

import type { HostNote } from '../../ports/gitHost';
import type { EngineNodeStatus } from '../../constants/nodeStatus';
import type { NodeOutcome, TransitionKey } from '../../runtime/transitions/types/transitions';
import type { TransitionAuthority } from '../../runtime/transitions/nodeTransitions';
import { parseNodeJsonPatch } from './nodeSupport/utils/ormRows';
import { loadStampedArtifactMeta } from './nodeSupport/utils/dryRunArtifactMeta';
import { stampNodeLease, stampRunLease } from './nodeSupport/utils/leaseRows';
import { commentRows, recordAgentReply, resolveComments } from './nodeSupport/utils/commentRows';
import { jsonInput, parseRow } from '@/lib/db/ormRowHelpers';
import { lastRunAgentId, persistRunRows, registerStartupRunRows, setRunAgentIdRow } from './nodeSupport/utils/runRows';
import type { NodeApprovalPolicy } from '../../runtime/triggers/nodeApprovalPolicy';
import type { FlowCtx } from './runContext/types/flowContext';
import { evalNodeInputMap } from './nodeSupport/utils/evalNodeInputMap';
import type { EventMeta } from '@/lib/db/types/eventMeta';

/**
 * Persistence helpers for node rows, artifacts, runs and flow-feed events —
 * the shared DB surface every node implementation builds on. Node
 * implementations never import `db` directly: every read/write they need
 * appears here as a named method (T1 seam).
 *
 * Status writes funnel into the {@link TransitionAuthority} (step 02,
 * Invariant 1): `applyTransition`/`applyTransitionFenced`/`publishOutcome`
 * are thin delegates, and `setNode` REFUSES `status`/`attempt_id` keys so no
 * node kind can smuggle a raw status write past the declared table. The
 * instance is constructed in `lib/composition` (decision Q9).
 *
 * Must never: write `nodes.status` or `attempt_id` outside the authority.
 */
export class NodeSupport {
  private readonly approvals: NodeApprovalPolicy | undefined;

  constructor(
    private readonly transitions: TransitionAuthority,
    /** The central approval gate (node-trigger-approval-split-plan §3.1).
     *  Injected by the composition root; omitted only by direct test
     *  constructions, which then never hold. */
    approvals?: NodeApprovalPolicy
  ) {
    this.approvals = approvals;
  }

  /**
   * Whether this flow's node holds its successful output for user approval —
   * the ONE consult `NodeDefinition.applyOutcome` makes to normalize a
   * successful outcome. Without an injected policy (test constructions) the
   * answer is never.
   */
  requiresApproval(flowId: string, nodeKey: string): Promise<boolean> {
    if (!this.approvals) return Promise.resolve(false);
    return this.approvals.requiresApproval(flowId, nodeKey);
  }

  /** One pure-DB sequence in a transaction — or joined to the caller's tx (step 06, Invariant 7). */
  transaction<T>(fn: (tx: Prisma.TransactionClient) => Promise<T>, tx?: Prisma.TransactionClient): Promise<T> {
    return db.transaction(fn, tx);
  }

  /** The flow-node row (null when absent), narrowed through the shared NodeRow mapper. */
  private async nodeRow(flowId: string, nodeKey: string): Promise<NodeRow | null> {
    const row = await db.prisma.node.findFirst({ where: { flowId, nodeKey } });
    return row ? parseRow(NodeRow, row, `node ${nodeKey} for flow ${flowId}`) : null;
  }

  async nodeByKey(flowId: string, key: string): Promise<NodeRow> {
    const n = await this.nodeRow(flowId, key);
    if (!n) throw new Error(`node ${key} not found for flow ${flowId}`);
    return n;
  }

  /** Like nodeByKey but null when the instance key is absent (optional chain stages). */
  async optionalNodeByKey(flowId: string, key: string): Promise<NodeRow | null> {
    return this.nodeRow(flowId, key);
  }

  /** First node row of a given built-in node type (instance keys may differ
   *  from the type; callers that address by node_key use `nodeByKey`). */
  async nodeByType(flowId: string, type: string): Promise<NodeRow | null> {
    const row = await db.prisma.node.findFirst({ where: { flowId, type } });
    return row ? parseRow(NodeRow, row, `node of type ${type} for flow ${flowId}`) : null;
  }

  /** A node's current status (null when the row is gone) — polling callers
   * use this to detect an external cancel/retry mid-wait. */
  /** The node row by id (null when absent) — the by-id sibling of
   *  {@link nodeByKey} for callers that address a row by its own id (the
   *  plan store's terminal-artifact check). */
  async nodeById(nodeId: string): Promise<NodeRow | null> {
    const row = await db.prisma.node.findUnique({ where: { id: nodeId } });
    return row ? parseRow(NodeRow, row, `node ${nodeId}`) : null;
  }

  async nodeStatus(nodeId: string): Promise<string | null> {
    const row = await db.prisma.node.findUnique({ where: { id: nodeId }, select: { status: true } });
    return row?.status ?? null;
  }

  /** A node's current attempt token (null when the row is gone or no run
   *  holds it) — polling callers compare it against the token they captured
   *  at run start to detect a cancel+retry supersede a status check alone
   *  cannot see (a successor is also `running`) — T05. */
  async nodeAttemptId(nodeId: string): Promise<string | null> {
    const row = await db.prisma.node.findUnique({ where: { id: nodeId }, select: { attemptId: true } });
    return row?.attemptId ?? null;
  }

  /**
   * Patch non-status node columns (input, output, agent_id, config …).
   * `status`/`attempt_id` are REFUSED — every status write goes through the
   * transition authority's declared table (Invariant 1), so a smuggled key
   * fails loudly here instead of landing unfenced in the DB.
   */
  async setNode(id: string, patch: Record<string, unknown>): Promise<void> {
    if ('status' in patch || 'attempt_id' in patch) {
      throw new ValidationError('node status writes go through the TransitionAuthority (declared transitions only)');
    }
    const keys = Object.keys(patch);
    if (keys.length === 0) return;
    // text→jsonb cast parity + column-name contract: pre-serialized strings
    // for the nodes JSONB columns (input/output/config) are parsed before
    // reaching Prisma, which the old `text → jsonb` cast used to do, and the
    // raw-era snake_case column keys map onto Prisma field names
    // (see parseNodeJsonPatch).
    await db.prisma.node.update({
      where: { id },
      data: { ...parseNodeJsonPatch(patch), updatedAt: new Date() } as Prisma.NodeUpdateInput,
    });
  }

  /**
   * Heartbeat a running stage's durable leases (step 03, Invariant 2):
   * extend `nodes.lease_until` (and `runs.lease_until` while a run row
   * exists — `runRowId` null when it does not yet; T25: the run ROW id from
   * `persistRun`, never the run_ref). Every loop that owns a
   * running node calls this at least every NODE_LEASE_HEARTBEAT_MS; the
   * reconciler's liveness test is `lease_until > now()`.
   */
  async heartbeatLeases(nodeId: string, runRowId: string | null): Promise<void> {
    await stampNodeLease(nodeId);
    if (runRowId) {
      await stampRunLease(runRowId);
    }
  }

  // ── transition-authority delegates (Invariant 1 funnels) ─────────────────

  /**
   * Apply a declared transition by (flow, nodeKey) — thin delegate to
   * `TransitionAuthority.apply` (from-set fenced; returns false on a missed
   * from-set, matching the fire-and-forget call sites that read-check first).
   * `tx` joins the write and its announcement into a caller's open
   * transaction (Invariant 7).
   */
  applyTransition(
    flowId: string,
    nodeKey: string,
    key: TransitionKey,
    opts: { toStatus?: EngineNodeStatus; patch?: Record<string, unknown>; detail?: string; tx?: QueryExecutor } = {}
  ): Promise<boolean> {
    return this.transitions.apply(flowId, nodeKey, key, opts);
  }

  /** Attempt-fenced transition by node id (chat-turn reverts); `tx` joins the
   *  write into a caller's open transaction (Invariant 7). */
  applyTransitionFenced(params: {
    flowId: string;
    nodeKey: string;
    nodeId: string;
    attemptId: string;
    key: TransitionKey;
    toStatus?: EngineNodeStatus;
    patch?: Record<string, unknown>;
    tx?: QueryExecutor;
  }): Promise<void> {
    return this.transitions.transitionFenced(params);
  }

  /**
   * THE terminal door for a finished run — thin delegate to
   * `TransitionAuthority.publishOutcome` (status + validated output in one
   * attempt-fenced statement). Node kinds never publish a terminal any other
   * way. `outputSchema` is the run-scoped contract a config-overridden run
   * compiled from its effective merged config — forwarded so the authority's
   * check re-validates the same contract the run did.
   */
  publishOutcome(params: {
    flowId: string;
    nodeKey: string;
    nodeId: string;
    attemptId?: string | null;
    outcome: NodeOutcome;
    tx?: QueryExecutor;
    outputSchema?: z.ZodType<Record<string, unknown>>;
  }): Promise<void> {
    return this.transitions.publishOutcome(params);
  }

  /** A chat row scoped to a refinement thread (the plan's sub-plan refines). */
  addMessage(
    flowId: string,
    nodeKey: string | null,
    role: 'user' | 'assistant',
    content: string,
    thread?: string | null
  ): Promise<void> {
    return db.addMessage(flowId, nodeKey, role, content, thread ?? null);
  }

  /**
   * The engine's one assistant-message seam (D9): a node's agent speaks to
   * the developer in the node's chat — the reply-envelope question during a
   * run. Role is fixed to 'assistant' and the thread stays null: this is the
   * node's main conversation, never a refinement thread. Confined to the
   * reply outcome — no other engine path writes assistant messages.
   */
  addNodeMessage(flowId: string, nodeKey: string, content: string): Promise<void> {
    return db.addMessage(flowId, nodeKey, 'assistant', content, null);
  }

  /**
   * Save a new artifact version — supersede + insert (with the version read)
   * in ONE transaction (step 06, Invariant 7): a crash never leaves a kind
   * with no draft artifact. Joins the caller's tx when passed.
   */
  async saveArtifact(
    nodeId: string,
    flowId: string,
    kind: string,
    content: string,
    meta?: unknown,
    status = ARTIFACT_STATUS.DRAFT,
    tx?: QueryExecutor
  ): Promise<{ id: string; version: number }> {
    return this.transaction(async t => {
      // dry-run provenance (task 27): every artifact a `dry-run` flow produces
      // is stamped `meta.dryRun: true` — the badge flag the renderer registry
      // reads — before the version lands
      const stamped = await loadStampedArtifactMeta(t, flowId, meta);
      const top = await t.artifact.findFirst({
        where: { nodeId, kind },
        orderBy: { version: 'desc' },
        select: { version: true },
      });
      const version = (top?.version ?? 0) + 1;
      await t.artifact.updateMany({
        where: { nodeId, kind, status: ARTIFACT_STATUS.DRAFT },
        data: { status: ARTIFACT_STATUS.SUPERSEDED },
      });
      const id = db.uid('art_');
      await t.artifact.create({
        data: {
          id,
          nodeId,
          flowId,
          kind,
          version,
          content,
          meta: stamped ? jsonInput(stamped) : Prisma.JsonNull,
          status,
          createdAt: new Date(),
        },
      });
      return { id, version };
    }, tx);
  }

  /**
   * Placeholder run row for the current attempt — written at the start of
   * `executeRun` so reconcile sees a run while the agent is still starting.
   * Row bookkeeping lives in `nodeSupport/utils/runRows`.
   */
  async registerStartupRun(flowId: string, nodeId: string, attemptId: string, apiToken?: string | null): Promise<void> {
    return registerStartupRunRows((fn, tx) => this.transaction(fn, tx), flowId, nodeId, attemptId, apiToken);
  }

  isStartupRun(agentRef: string): boolean {
    return agentRef === RUN_AGENT_REF.PENDING;
  }

  /** Upgrade the placeholder run row (or close stale rows and insert fresh) — see `runRows`.
   *  `attemptId` is the run's held attempt token (T05); omitted, the node
   *  row's current token is used. */
  async persistRun(
    flowId: string,
    nodeId: string,
    agentId: string,
    runId: string,
    apiToken?: string | null,
    attemptId?: string | null
  ): Promise<string> {
    return persistRunRows((fn, tx) => this.transaction(fn, tx), flowId, nodeId, agentId, runId, apiToken, attemptId);
  }

  async lastAgentId(nodeId: string, tx?: QueryExecutor): Promise<string | null> {
    return lastRunAgentId(nodeId, tx);
  }

  /** Update the run row with the real agent/session id once known (local mode). */
  async setRunAgentId(runId: string, agentId: string): Promise<void> {
    return setRunAgentIdRow(runId, agentId);
  }

  // ── artifacts ────────────────────────────────────────────────────────────

  /**
   * Mark one artifact version approved — the plan finalization effect's
   * acceptance write (approve_plan's successor, node-trigger-approval-split
   * plan §4.1). Idempotent: a re-approve keeps the row approved.
   */
  async approveArtifact(id: string): Promise<void> {
    await db.prisma.artifact.updateMany({
      where: { id },
      data: { status: ARTIFACT_STATUS.APPROVED },
    });
  }

  /** The flow's latest artifact of a kind (by version), optionally scoped to
   * the node rows of one type (e.g. only the plan node's plan artifacts when
   * a template holds several nodes that save the same kind). Raw meta comes
   * back unparsed — callers own their schema.
   */
  async latestArtifact(
    flowId: string,
    kind: string,
    opts: { nodeType?: string; nodeId?: string } = {}
  ): Promise<{ id: string; version: number; content: string; meta: unknown } | null> {
    return (await this.artifactsOfKind(flowId, kind, { ...opts, limit: 1 }))[0] ?? null;
  }

  /** A kind's artifacts within a flow, newest first, `limit`-bounded. `nodeId`
   *  scopes to ONE node instance (T10): artifact rows always carry their
   *  owning node id (`node_id` is NOT NULL and `saveArtifact` takes it), so a
   *  scoped read strictly filters — legacy rows are already instance-owned.
   *  Callers that own durable per-instance state (progress, ledgers, plan
   *  versions) must pass it; `nodeType` alone spans every instance of a kind. */
  async artifactsOfKind(
    flowId: string,
    kind: string,
    opts: { nodeType?: string; nodeId?: string; limit?: number } = {}
  ): Promise<{ id: string; version: number; content: string; meta: unknown }[]> {
    const found = await db.prisma.artifact.findMany({
      where: {
        kind,
        ...(opts.nodeId ? { nodeId: opts.nodeId } : {}),
        node: { flowId, ...(opts.nodeType ? { type: opts.nodeType } : {}) },
      },
      orderBy: [{ version: 'desc' }, { createdAt: 'desc' }],
      take: opts.limit ? Math.trunc(opts.limit) : undefined,
      select: { id: true, version: true, content: true, meta: true },
    });
    return found.map(a => ({ id: a.id, version: a.version, content: a.content, meta: a.meta }));
  }

  // ── branches ─────────────────────────────────────────────────────────────

  /** A branch row's MR iid (null when the branch has no merge request yet). */
  async branchMrIid(flowId: string, name: string): Promise<number | null> {
    const row = await db.prisma.branch.findFirst({ where: { flowId, name }, select: { mrIid: true } });
    return row?.mrIid ?? null;
  }

  // ── comments ─────────────────────────────────────────────────────────────

  /**
   * A flow's open MR comments (validated by the shared row mapper), in
   * deterministic order (G12) — the resolve prompt's comment list and the
   * contract's decision coverage are built from this ordering. The row
   * helpers live in {@link ./nodeSupport/utils/commentRows} (shrink-only, §12).
   */
  async openComments(flowId: string, mrIid?: number | null): Promise<CommentRow[]> {
    return commentRows({
      flowId,
      status: COMMENT_STATUS.OPEN,
      ...(mrIid != null ? { mrIid } : {}),
    });
  }

  /** Record an agent resolution for a comment row. */
  resolveComment(id: string): Promise<void> {
    return this.resolveComments([id]);
  }

  /** Mark several comment rows resolved-by-agent in one statement (G9). */
  async resolveComments(ids: readonly string[]): Promise<void> {
    return resolveComments(ids);
  }

  /**
   * The MR's agent-authored comment rows (`resolved_by='agent'`) — the resolve
   * prompt's "already replied — awaiting reviewer" markers (G11): an open row
   * in the same discussion means the agent answered it last cycle and the
   * reviewer hasn't responded yet. Deterministic order for the prompt.
   */
  async agentReplies(flowId: string, mrIid?: number | null): Promise<CommentRow[]> {
    return commentRows({
      flowId,
      resolvedBy: RESOLVED_BY_AGENT,
      ...(mrIid != null ? { mrIid } : {}),
    });
  }

  /** The agent's just-posted thread reply as a local comment row (G10) — the ingest-race guard and marker semantics live in the utils module. */
  async recordAgentReply(params: {
    flowId: string;
    mrIid: number | null;
    discussionId: string;
    body: string;
    note: HostNote;
  }): Promise<void> {
    return recordAgentReply(params);
  }

  // ── flows ────────────────────────────────────────────────────────────────

  /** Point the flow's merge-request branch at `branch`. */
  async setFlowBranch(flowId: string, branch: string): Promise<void> {
    await db.prisma.flow.update({ where: { id: flowId }, data: { mrBranch: branch } });
  }

  // ── template input_map (build-standalone-flows.md A2/A3) ─────────────────

  /**
   * The template node's `input_map` fields evaluated over the flow context —
   * the SAME evaluation the StageRunner's run path applies at run time,
   * exposed to node kinds that must consult a mapped field BEFORE a run
   * exists (the build planner's `input_map.plan` fallback). The evaluation
   * lives in {@link ./nodeSupport/utils/evalNodeInputMap} — the engine
   * class-size gate (§12) keeps this class shrink-only.
   */
  async evalNodeInputMap(ctx: FlowCtx, nodeKey: string): Promise<Record<string, unknown>> {
    return evalNodeInputMap(ctx, nodeKey);
  }

  // ── feed events ──────────────────────────────────────────────────────────

  /** A flow-feed event of any type ("pipeline", "error", "log"); `tx` joins the
   *  caller's completion transaction (step 06, Invariant 7). Named lifecycle
   *  transitions go through `emitLifecycle`. */
  emit(
    flowId: string,
    nodeId: string | null,
    type: string,
    message: string,
    data?: Record<string, unknown>,
    tx?: QueryExecutor,
    meta?: EventMeta
  ): Promise<void> {
    return db.emitEvent(flowId, nodeId, type, message, data, tx, meta);
  }

  /** The lifecycle event: run transitions and state changes the UI trail is built from. */
  emitLifecycle(
    flowId: string,
    nodeId: string | null,
    message: string,
    data?: Record<string, unknown>,
    tx?: QueryExecutor,
    meta?: EventMeta
  ): Promise<void> {
    return db.emitEvent(flowId, nodeId, EVENT_KIND.LIFECYCLE, message, data, tx, meta);
  }
}
