import 'server-only';

import { db } from '../../../db/app';
import type { FlowRow, NodeRow } from '../../../db/rows';
import { engineParts } from '../../../composition/container';
import { flowEngine } from '../../flowEngine';
import { agentPortRegistry } from '../../ports/agentPort';
import { flowCtxHelper } from '../../nodes/shared/runContext';
import { type FlowCtx } from '../../nodes/shared/runContext/types/flowContext';
import type { NodeSupport } from '../../nodes/shared/nodeSupport';
import { EVENT_KIND, RUN_STATUS } from '../../constants/vocabulary';
import { NODE_STATUS } from '../../constants/nodeStatus';
import { RUN_MODE } from '../../../../constants/execution';
import { RunSupersededError } from '../../errors/runSupersededError';
import type { RecoveryResult } from '../../nodes/shared/types/recovery';
import { moduleLogger } from '../../../logging/logger';

const logger = moduleLogger('recovery-driver');
import type { AgentRunResult } from '../../ports/agentPort';
import type { RecoveryHost } from './types/reconcile';

/**
 * RecoveryDriver — drives one lease-expired `running` node to
 * recovered-or-manual (Invariant 3; owns the fixed `recover()` ABI of
 * Invariant 4 — step 05: `def.recover` returns a
 * `{kind:"recovered"} | {kind:"manual", reason}` result and never throws; the
 * single try/catch that enforces the never-throws contract lives at the
 * recovery seam, `FlowEngine.completeNodeFromResult`). A failure here maps to
 * `failOrphanedNode` (manual — the user retries), so the reconciler
 * pass itself is crash-safe per node.
 *
 * Liveness here is lease + persisted agent state, never in-process handles:
 * the worker-side driver probes the run row's lease first, then the SDK's
 * persisted session store (local mode) or the runtime API (cloud mode). The
 * one handle check that remains (`hasActiveRun`) is a fast-path for runs
 * executing in THIS process — correct in web and worker alike.
 */
export class RecoveryDriver {
  /** cloud runs we've re-attached to in this process (avoid double streaming) */
  private readonly reattached = new Set<string>();

  constructor(
    private readonly host: RecoveryHost = flowEngine,
    private readonly support: NodeSupport = engineParts.nodeSupport
  ) {}

  /**
   * Recover one expired node. The fixed ABI (step 05): resolves on
   * recovered/failed, never throws — an internal error fails the node
   * manually with the reason.
   */
  async recover(flow: FlowRow, node: { id: string; nodeKey: string }): Promise<void> {
    try {
      const full = await this.support.nodeByKey(flow.id, node.nodeKey);
      if (full.status !== NODE_STATUS.RUNNING) return; // a concurrent pass already moved it
      await this.recoverNode(flow, full);
    } catch (e: unknown) {
      const reason = e instanceof Error ? e.message : String(e);
      await this.failOrphanedNode(flow.id, node.id, node.nodeKey, `recovery failed: ${reason}`).catch(() => {});
    }
  }

  private async recoverNode(flow: FlowRow, node: NodeRow): Promise<void> {
    const runRow = await this.latestRunLeaseState(node.id);
    // the run's own lease is still current — whichever process started it is
    // alive and heartbeating (the worker reconciles runs owned by the web
    // process; liveness is the lease, never this process's handle set)
    if (runRow?.leaseLive) return;
    // dry-run (task 27, design §7): the simulation harness's runs live in its
    // in-memory port — a restart cannot re-attach, so the node fails loudly
    // instead of probing the REAL cloud runtime with the fake run's ids
    if (flow.executionMode === RUN_MODE.DRY_RUN) {
      await this.failOrphanedNode(
        flow.id,
        node.id,
        node.nodeKey,
        'the dry-run harness keeps its runs in memory. A restart cannot re-attach; delete the trace or start a fresh dry run',
        node.attemptId
      );
      return;
    }
    const ctx = await this.host.ctx(flow.id);
    if (flow.executionMode === 'local') {
      return this.recoverLocal(ctx, flow, node, runRow);
    }
    return this.recoverCloud(ctx, flow, node, runRow);
  }

  /**
   * The newest run row of a node with its lease liveness.
   *
   * Contained raw (target-architecture §9, Invariant 3): liveness is the
   * run's lease against DB-server time (`lease_until > now()` — never the
   * app clock; the step 03 skew rule), a computed column Prisma's query API
   * cannot express.
   */
  private async latestRunLeaseState(
    nodeId: string
  ): Promise<{ agentRef: string; runRef: string; leaseLive: boolean } | undefined> {
    return (
      await db.prisma.$queryRawUnsafe<{ agentRef: string; runRef: string; leaseLive: boolean }[]>(
        `SELECT agent_ref AS "agentRef", run_ref AS "runRef", (lease_until > now()) AS "leaseLive"
       FROM runs WHERE node_id=$1 AND status=$2 ORDER BY created_at DESC LIMIT 1`,
        nodeId,
        RUN_STATUS.RUNNING
      )
    )[0];
  }

  // ── local mode: the in-process handle means alive; otherwise the SDK's ────
  // ── persisted run state is the ground truth ───────────────────────────────
  private async recoverLocal(
    ctx: FlowCtx,
    flow: FlowRow,
    node: NodeRow,
    runRow: { agentRef: string; runRef: string } | undefined
  ): Promise<void> {
    const { flow: flowCtx } = ctx;
    const port = await agentPortRegistry.forMode('local');
    // run still owned by this process → genuinely running, nothing to do
    if (runRow && port.hasActiveRun(runRow.runRef)) return;

    if (!runRow) {
      await this.failOrphanedNode(flowCtx.id, node.id, node.nodeKey, 'node was left running without an active run', node.attemptId);
      return;
    }

    if (this.support.isStartupRun(runRow.agentRef)) {
      await this.failOrphanedNode(flowCtx.id, node.id, node.nodeKey, 'node startup was interrupted', node.attemptId);
      return;
    }

    // Not owned by this process: local agent loops run in-process, so the run
    // is no longer executing. Ask the SDK's persisted run state what happened.
    // The probe must use the run's own cwd (the flow's worktree when it used
    // one) — the SDK keys persisted sessions on it.
    const runCwd = flowCtxHelper.runCwd(ctx);
    const sessionId = runRow.agentRef;
    const probe =
      sessionId && runCwd ? await port.inspectSession(sessionId, runRow.runRef, runCwd).catch(() => null) : null;

    if (!probe) {
      await this.failOrphanedNode(
        flowCtx.id,
        node.id,
        node.nodeKey,
        'server restarted mid-run and the agent session could not be re-attached',
        node.attemptId
      );
      return;
    }

    if (!probe.completed) {
      await this.failOrphanedNode(
        flowCtx.id,
        node.id,
        node.nodeKey,
        'server restarted mid-run. The agent session shows an unfinished turn',
        node.attemptId
      );
      return;
    }

    // the turn finished before the server died — recover it
    await db.emitEvent(
      flowCtx.id,
      node.id,
      EVENT_KIND.LIFECYCLE,
      `server restarted. Re-attached to the agent session; the ${node.nodeKey} turn had finished, recovering`
    );
    await this.completeNodeFromResult(
      ctx,
      node,
      { id: runRow.runRef, status: RUN_STATUS.FINISHED, result: probe.text },
      'recovered from the persisted agent session after server restart'
    );
  }

  // ── cloud mode: ask the runtime's API ─────────────────────────────────────
  private async recoverCloud(
    ctx: FlowCtx,
    flow: FlowRow,
    node: NodeRow,
    runRow: { agentRef: string; runRef: string } | undefined
  ): Promise<void> {
    const { flow: flowCtx } = ctx;
    const port = await agentPortRegistry.forMode('cloud');
    if (!runRow) {
      await this.failOrphanedNode(flowCtx.id, node.id, node.nodeKey, 'node was left running without an active run', node.attemptId);
      return;
    }

    if (this.support.isStartupRun(runRow.agentRef)) {
      await this.failOrphanedNode(flowCtx.id, node.id, node.nodeKey, 'node startup was interrupted', node.attemptId);
      return;
    }

    const query = await port.getRun({ agentId: runRow.agentRef, runId: runRow.runRef });
    if (query.state === 'unavailable') {
      await this.failOrphanedNode(flowCtx.id, node.id, node.nodeKey, query.error.message, node.attemptId);
      return;
    }
    const TERMINAL: readonly string[] = [RUN_STATUS.FINISHED, RUN_STATUS.ERROR, RUN_STATUS.CANCELLED];
    if (query.state === 'terminal' && TERMINAL.includes(query.result.status)) {
      await this.completeNodeFromResult(ctx, node, query.result, 'reconciled from the git/agent API');
      return;
    }

    // still running — re-attach once and stream it to completion
    if (this.reattached.has(runRow.runRef)) return;
    this.reattached.add(runRow.runRef);
    await db.emitEvent(
      flowCtx.id,
      node.id,
      EVENT_KIND.LIFECYCLE,
      `re-attached to ${node.nodeKey} run on the agent runtime (server restarted)`
    );
    void (async () => {
      try {
        const final = await port.stream(
          { agentId: runRow.agentRef, runId: runRow.runRef },
          {
            onStatus: s => this.emitStreamEvent(flowCtx.id, node.id, EVENT_KIND.STATUS, `run ${s}`),
            onAssistant: t => this.emitStreamEvent(flowCtx.id, node.id, EVENT_KIND.ASSISTANT, t),
            onThinking: t => this.emitStreamEvent(flowCtx.id, node.id, EVENT_KIND.THINKING, t.slice(0, 500)),
            onTool: (name, status, args) =>
              this.emitStreamEvent(flowCtx.id, node.id, EVENT_KIND.TOOL, `${name}: ${status}`, {
                args: JSON.stringify(args ?? {}).slice(0, 300),
              }),
          }
        );
        await this.completeNodeFromResult(ctx, node, final.result, 'completed after re-attach');
      } catch (e: unknown) {
        await this.failOrphanedNode(
          flowCtx.id,
          node.id,
          node.nodeKey,
          `lost run stream: ${e instanceof Error ? e.message : e}`,
          node.attemptId
        );
      } finally {
        this.reattached.delete(runRow.runRef);
      }
    })().catch((e: unknown) => {
      // the background task is fire-and-forget: a failure inside its own
      // catch/finally (e.g. failOrphanedNode hitting a DB error) must be
      // logged, never left as an unhandled rejection
      logger.error({ err: e, flowId: flowCtx.id, nodeKey: node.nodeKey }, 're-attach task failed');
    });
  }

  /** Fire-and-forget emit for stream callbacks (their contract is `void`):
   *  a failed event write is logged, never an unhandled rejection. */
  private emitStreamEvent(
    flowId: string,
    nodeId: string,
    type: string,
    message: string,
    data?: Record<string, unknown>
  ): void {
    void db.emitEvent(flowId, nodeId, type, message, data).catch((e: unknown) => {
      logger.warn({ err: e, flowId, nodeId, type }, 'event emit failed');
    });
  }

  /**
   * Finish a running node from a run result obtained out-of-band (server
   * restart recovery / cloud re-attach) — the recovery seam itself: delegates
   * to the node's own recover().
   */
  async completeNodeFromResult(c: FlowCtx, node: NodeRow, result: AgentRunResult, note: string): Promise<boolean> {
    await db.prisma.run.updateMany({
      // T05: close only the snapshot attempt's run rows — a successor's live
      // run row (cancel + retry mid-recovery) must survive.
      where: {
        nodeId: node.id,
        status: RUN_STATUS.RUNNING,
        ...(node.attemptId ? { attemptId: node.attemptId } : {}),
      },
      data: {
        status: result.status === RUN_STATUS.FINISHED ? RUN_STATUS.FINISHED : RUN_STATUS.ERROR,
        leaseUntil: null,
        updatedAt: db.now(),
      },
    });
    if (node.status !== NODE_STATUS.RUNNING) return true; // already reconciled by a concurrent pass

    const def = await this.host.defOf(c.flow.id, node.nodeKey);
    // The fixed recover() ABI (Invariant 4, step 05): a throw out of a def's
    // recover() is caught ONCE here — the recovery seam — and mapped to
    // `manual` + an error event, so the reconciler pass never sees a
    // recovery throw.
    let recovery: RecoveryResult;
    try {
      recovery = await def.recover(c, node, result, note);
    } catch (e: unknown) {
      const reason = e instanceof Error ? e.message : String(e);
      await engineParts.events.error(
        c.flow.id,
        node.nodeKey,
        `${node.nodeKey} recover() threw. Recovery failed: ${reason}`
      );
      recovery = { kind: 'manual', reason: `recover() threw: ${reason}` };
    }
    if (recovery.kind === 'recovered') return true;

    // recovery is manual → fail the node so the user can retry — fenced on
    // the snapshot attempt (T05): a superseded recovery (incl. one whose
    // fenced applyOutcome threw above and was mapped to manual) must never
    // fail the successor.
    try {
      await engineParts.transitions.apply(c.flow.id, node.nodeKey, 'recoverDeclined', {
        attemptId: node.attemptId ?? undefined,
      });
    } catch (e: unknown) {
      if (e instanceof RunSupersededError) return true;
      throw e;
    }
    await engineParts.events.error(
      c.flow.id,
      node.nodeKey,
      `${node.nodeKey} recovery is manual (${recovery.reason}). Retry the node to continue`
    );
    return true;
  }

  /**
   * Reconciler surface: mark an orphaned run's node failed (nothing
   * recoverable) through the declared `orphanFail` transition.
   */
  async failOrphanedNode(
    flowId: string,
    nodeId: string,
    nodeKey: string,
    reason: string,
    /** Snapshot attempt to fence on (T05); omitted = reconciler-only
     *  unfenced write (the driver catch path, which holds no snapshot). */
    attemptId?: string | null
  ): Promise<void> {
    let applied: boolean;
    try {
      applied = await engineParts.transitions.apply(flowId, nodeKey, 'orphanFail', {
        attemptId: attemptId ?? undefined,
      });
    } catch (e: unknown) {
      if (e instanceof RunSupersededError) return; // successor owns the node
      throw e;
    }
    if (!applied) return; // already reconciled by a concurrent pass
    await db.prisma.run.updateMany({
      where: { nodeId, status: RUN_STATUS.RUNNING, ...(attemptId ? { attemptId } : {}) },
      data: { status: RUN_STATUS.ERROR, leaseUntil: null, updatedAt: db.now() },
    });
    await engineParts.events.error(flowId, nodeKey, `${nodeKey}: ${reason}. Retry the node to continue`);
  }
}
