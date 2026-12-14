import 'server-only';

import { db } from '../../db/app';
import { NodeRow } from '../../db/rows';
import { NODE_KEYS } from '../constants/nodeKeys';
import { NotFoundError, ValidationError } from '../../errors';
import { parseRow } from '@/lib/db/ormRowHelpers';
import { TRIGGER_SOURCE } from '../runtime/triggers/constants/triggerSources';
import { NODE_STATUS } from '../constants/nodeStatus';
import type { TransitionKey } from '../runtime/transitions/types/transitions';
import type { TriggerResult } from '../runtime/triggers/types/triggerGateway';
import { NodeDefinition } from '../nodes/shared/nodeDefinition';
import type { ManualRunHost } from './types/manualRunHost';

/**
 * FlowManualRunService — the generic manual node start (the runtime panel's
 * Run), carved out of the FlowEngine facade (step 07's composition-only
 * collapse). A failed entry node re-runs from the form (its recorded input
 * never satisfied the contract, so the retry path can't help); everything
 * else claims `runFromPending` through the gateway — the atomic duplicate
 * fence (step 06): a racer that claimed first loses atomically and emits the
 * typed skip event.
 *
 * Must never: run the plan node manually (its input paths are the chat rail
 * and the trigger-materialized auto start — `PlanTriggerPlanner`), start a
 * node whose joins are unsatisfied, or bypass the post-terminal dispatch —
 * the manual path must mirror the engine's auto start exactly. The joins
 * check runs BEFORE the claim (a typed `joins_unsatisfied` skip leaves the
 * node pending/untouched — claiming first and failing in the background
 * would fail a node whose only fault was an early click); the in-task
 * re-check stays as the race-window invariant.
 */
export class FlowManualRunService {
  constructor(private readonly host: ManualRunHost) {}

  async runNodeManual(
    flowId: string,
    nodeKey: string,
    opts: { prompt?: string; model?: string; input?: Record<string, unknown> } = {}
  ): Promise<TriggerResult> {
    const def = await this.host.defOf(flowId, nodeKey);
    if (def.chainRole === NODE_KEYS.PLAN) {
      throw new ValidationError('The plan node only accepts input via POST /api/flows/:id/chat');
    }
    const row = await db.prisma.node.findFirst({ where: { flowId, nodeKey } });
    const node = row ? parseRow(NodeRow, row, `node ${nodeKey} for flow ${flowId}`) : null;
    if (!node) throw new NotFoundError('node', nodeKey);
    // joins pre-claim: an early manual start (e.g. a panel Deploy button on a
    // still-blocked node) skips typed and leaves the node untouched — the
    // claim must not win first and strand the node failed behind it
    const graphSoFar = await this.host.graph(flowId);
    if (graphSoFar && !(await this.host.joinSatisfied(flowId, graphSoFar, nodeKey))) {
      return { started: false, skipped: true, reason: 'joins_unsatisfied' };
    }
    // the status read only SELECTS the claim key — the claim's from-set still
    // decides (a racer that claimed first loses atomically and emits the
    // typed skip event; the old status pre-read throw is gone, step 06).
    // A done node re-runs through `manualStage` (PENDING/FAILED/DONE → RUNNING,
    // the pipeline/review panel re-run door) instead of `runFromPending`
    // skipping typed — the API-level done re-run (the verify panel itself
    // uses the preview door below, which never re-runs).
    const claimKey: TransitionKey =
      node.status === NODE_STATUS.FAILED && def.isEntry ? 'retry' : node.status === NODE_STATUS.DONE ? 'manualStage' : 'runFromPending';
    const result = await this.host.claimTrigger({
      flowId,
      nodeKey,
      source: TRIGGER_SOURCE.UI,
      key: claimKey,
    });
    if (!result.started) return result;
    this.host.bg(flowId, nodeKey, async () => {
      const g = await this.host.graph(flowId);
      if (g && !(await this.host.joinSatisfied(flowId, g, nodeKey))) {
        throw new Error('upstream nodes must finish before this run can start');
      }
      // `input` carries the values the user provided at trigger time (the
      // start node's contract form) — it IS the payload. With no explicit
      // input, agent-style nodes (inheritsParentInput) take the merged
      // upstream outputs — the manual path must mirror the engine's auto
      // start (StageRunner.startNodeStage), otherwise `{{input.*}}` renders
      // empty — and prompt/model keep today's shape for agent nodes on top.
      const rawInput =
        opts.input && typeof opts.input === 'object'
          ? { ...opts.input }
          : {
              ...(def.inheritsParentInput
                ? await this.host.inheritedInput(flowId, nodeKey, await this.host.ctx(flowId))
                : {}),
              prompt: opts.prompt ?? null,
              model: opts.model ?? null,
            };
      await this.host.runNode(flowId, nodeKey, rawInput);
      // the post-terminal dispatch (step 07): child-terminal notifications +
      // the registered lifecycle effects, falling through to the edge walk
      await this.host.postTerminal(flowId, nodeKey);
      // T05: the claim's token fences this run's stageError on failure
    }, result.attemptId);
    return result;
  }

  /**
   * The deploy-to-inspect preview door (the verify panel's Deploy): brings
   * the node's sandbox up WITHOUT running the node — no claim, so the node
   * status, output and verdict are untouched (pending stays pending, a done
   * node's recorded verification stands). Detached (`bg` with NO nodeKey —
   * a provision failure must never failFromRunning a node that never
   * claimed; the def emits its own lifecycle failure instead). The joins
   * pre-check mirrors runNodeManual's: before upstream finishes there is no
   * meaningful app to inspect, and the skip is typed + non-destructive.
   * A running/waiting node owns its sandbox already — rejected loudly.
   * Unsupported kinds reject before any work (`defSupportsPreview`).
   */
  async previewNodeSandbox(flowId: string, nodeKey: string): Promise<TriggerResult> {
    const def = await this.host.defOf(flowId, nodeKey);
    if (!defSupportsPreview(def)) {
      throw new ValidationError(`node ${nodeKey} does not support sandbox preview`);
    }
    const row = await db.prisma.node.findFirst({ where: { flowId, nodeKey } });
    const node = row ? parseRow(NodeRow, row, `node ${nodeKey} for flow ${flowId}`) : null;
    if (!node) throw new NotFoundError('node', nodeKey);
    if (node.status === NODE_STATUS.RUNNING || node.status === NODE_STATUS.WAITING) {
      throw new ValidationError(`node ${nodeKey} is ${node.status} — its run owns the sandbox already`);
    }
    const graph = await this.host.graph(flowId);
    if (graph && !(await this.host.joinSatisfied(flowId, graph, nodeKey))) {
      return { started: false, skipped: true, reason: 'joins_unsatisfied' };
    }
    this.host.bg(flowId, null, async () => {
      const ctx = await this.host.ctx(flowId);
      const cfg = await this.host.nodeConfigFor(flowId, nodeKey);
      await def.previewSandbox(ctx, cfg);
    });
    return { started: true };
  }

  /** Tear down the preview sandbox (the verify panel's Stop preview). Inline
   *  — a destroy is one host call; an unsupported kind rejects loudly.
   *  T11 guard (mirrors the Deploy door): a running/waiting node owns its
   *  sandbox — a run may have adopted the preview row, so Stop preview
   *  refuses loudly instead of destroying the verification's sandbox. */
  async teardownPreviewSandbox(flowId: string, nodeKey: string): Promise<void> {
    const def = await this.host.defOf(flowId, nodeKey);
    if (!defSupportsPreview(def)) {
      throw new ValidationError(`node ${nodeKey} does not support sandbox preview`);
    }
    const row = await db.prisma.node.findFirst({ where: { flowId, nodeKey } });
    const node = row ? parseRow(NodeRow, row, `node ${nodeKey} for flow ${flowId}`) : null;
    if (!node) throw new NotFoundError('node', nodeKey);
    if (node.status === NODE_STATUS.RUNNING || node.status === NODE_STATUS.WAITING) {
      throw new ValidationError(`node ${nodeKey} is ${node.status} — its run owns the sandbox already; stop preview refused`);
    }
    const ctx = await this.host.ctx(flowId);
    await def.stopPreviewSandbox(ctx);
  }
}

/** Whether this def overrides the preview hooks (the base defaults return
 *  false; comparing against the base prototype identifies an override
 *  without probing side effects). */
const defSupportsPreview = (def: {
  previewSandbox: NodeDefinition['previewSandbox'];
}): boolean => def.previewSandbox !== NodeDefinition.prototype.previewSandbox;
