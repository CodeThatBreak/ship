import 'server-only';

import { db } from '../../../db/app';
import type { FlowRow } from '../../../db/rows';
import { engineParts } from '../../../composition/container';
import { flowEngine } from '../../flowEngine';
import { usageTracker } from '../../harness/usageTracker';
import type { TransitionAuthority } from '../transitions/nodeTransitions';
import type { TransitionEvents } from '../transitions/transitionEvents';
import type { WaitStore } from '../waits/waitStore';
import { FLOW_STATUS } from '@/constants/flow';
import { EVENT_KIND } from '../../constants/vocabulary';
import { NODE_STATUS } from '../../constants/nodeStatus';
import type { FlowLifecycleAuthority } from '../flowLifecycle/flowLifecycleAuthority';
import {
  FLOW_COMPLETED_EVENT,
  FLOW_REOPENED_EVENT,
  FLOW_SETTLE_SECONDS,
  LIVE_JOB_STATUSES,
  QUIESCENCE_BLOCKING_NODE_STATUSES,
} from '../flowLifecycle/constants/flowLifecycle';
import { sqlMarks } from '../transitions/utils/transitionLookup';
import { ApprovedHandler } from './approvedHandler';
import { AwaitingApprovalHandler } from './awaitingApprovalHandler';
import { FLOW_SELECT } from './constants/flowSelect';
import { RECENTLY_SETTLED_SECONDS } from './constants/recencyWindow';
import { DoneHandler } from './doneHandler';
import { RecoveryDriver } from './recoveryDriver';
import { RunningHandler } from './runningHandler';
import { PendingHandler } from './pendingHandler';
import type { NodeStateView, PendingHost, RecoveryHost } from './types/reconcile';
import { WaitingHandler } from './waitingHandler';

/**
 * Reconciler v2 — walks EVERY non-terminal node state of a flow and drives
 * it toward terminal-or-actionable (Invariant 3, step 03): `running` with an
 * expired lease → recovery; `waiting` past its durable deadline → fire;
 * `waiting`/`awaiting_approval` with a dead upstream → failed + event;
 * `approved` build without an MR → revert to `awaiting_approval`; a gate-off
 * build resting `done` without an MR and without a live `mr_create` job →
 * revert to `failed` (node-trigger-approval-split plan §4.3); a `pending`
 * auto node whose join is satisfied → re-started (the lost-advance /
 * lost-start backstop behind the T06 journals, T07; manual nodes excluded).
 *
 * The pass is idempotent and cheap (lease/wait comparisons in SQL on
 * DB-server time), so it runs every worker tick and on flow open — the old
 * 20s per-flow throttle that let a crashed flow sit visibly stuck is gone.
 * No guessing: every branch verifies durable state first.
 *
 * The reconciler also owns the flow-status lifecycle walks (flow-lifecycle
 * plan §1.3, {@link reconcileFlowLifecycle}): the COMPLETE pass settles a
 * quiescent `active` flow to `done` (zero blocking nodes, zero live jobs,
 * last write past the settle window), and the HEAL pass re-opens a terminal
 * flow that still holds blocking work (the crash-window backstop the
 * transition authority's in-transaction re-open cannot cover). Both passes
 * are idempotent and error-contained per flow.
 *
 * Must never: write `nodes.status` outside the authority, write
 * `flows.status` outside the {@link FlowLifecycleAuthority}'s CAS methods,
 * compare a lease or wait deadline against app-server time, or skip a
 * non-terminal state (a new status the matrix does not know about fails the
 * walk loudly).
 */
export class Reconciler {
  private readonly running: RunningHandler;
  private readonly waiting: WaitingHandler;
  private readonly awaitingApproval: AwaitingApprovalHandler;
  private readonly approved: ApprovedHandler;
  private readonly done: DoneHandler;
  private readonly pending: PendingHandler;
  private readonly events: TransitionEvents;
  private readonly lifecycle: FlowLifecycleAuthority;

  constructor(
    opts: {
      transitions?: TransitionAuthority;
      events?: TransitionEvents;
      waits?: WaitStore;
      host?: RecoveryHost;
      pendingHost?: PendingHost;
      lifecycle?: FlowLifecycleAuthority;
    } = {}
  ) {
    const transitions = opts.transitions ?? engineParts.transitions;
    const events = opts.events ?? engineParts.events;
    const recovery = new RecoveryDriver(opts.host ?? flowEngine);
    this.running = new RunningHandler(recovery);
    this.waiting = new WaitingHandler(transitions, events, opts.waits ?? flowEngine.waitsStore);
    this.awaitingApproval = new AwaitingApprovalHandler(transitions, events);
    this.approved = new ApprovedHandler(transitions, events);
    this.done = new DoneHandler(transitions, events, engineParts.nodeSupport);
    this.pending = new PendingHandler(opts.pendingHost ?? flowEngine);
    this.events = events;
    this.lifecycle = opts.lifecycle ?? engineParts.lifecycle;
  }

  /**
   * One idempotent pass over a flow's non-terminal nodes. Safe under repeated
   * invocation (conditional transitions + claim-fenced recovery make every
   * action a no-op on the second pass).
   */
  async reconcileFlow(flowId: string): Promise<void> {
    // legacy runs captured without cost (and stale estimates) get a cost from
    // our list-price calculation — once per process, non-blocking
    void usageTracker.backfillCosts().catch(() => {});
    const flow = await db.prisma.flow.findUnique({ where: { id: flowId }, select: FLOW_SELECT });
    if (!flow || flow.status !== FLOW_STATUS.ACTIVE) return;
    await this.reconcileNodeStates(flow as unknown as FlowRow);
  }

  /**
   * The flow-status lifecycle walks (flow-lifecycle plan §1.3): two
   * idempotent, cheap passes beside the per-flow state walk.
   *
   * COMPLETE pass — active flows with zero nodes in
   * {@link QUIESCENCE_BLOCKING_NODE_STATUSES}, zero jobs in
   * {@link LIVE_JOB_STATUSES}, and a last write older than
   * {@link FLOW_SETTLE_SECONDS} (DB-clock recency — mirrors DoneHandler's
   * guard against the sub-second gap between a terminal write and a follow-on
   * effect's journal enqueue) are completed through
   * `FlowLifecycleAuthority.completeIfQuiescent`; the CAS re-checks the
   * quiescence fence at WRITE time (INV-F2), so a claim landing between the
   * candidate read and the UPDATE is never missed. Only a true CAS hit emits
   * the completion announcement.
   *
   * HEAL pass — terminal flows (`done`/`failed`) still holding a blocking
   * node are re-opened through `reopenIfTerminal` (INV-F4); only a true CAS
   * hit emits the warning announcement.
   *
   * A flow's error is contained like the state walk's — event + next flow;
   * one bad row never aborts the pass.
   */
  async reconcileFlowLifecycle(): Promise<void> {
    const nodeMarkStart = 2;
    const jobMarkStart = nodeMarkStart + QUIESCENCE_BLOCKING_NODE_STATUSES.length;
    const settleMark = jobMarkStart + LIVE_JOB_STATUSES.length;
    const candidates = await db.prisma.$queryRawUnsafe<{ id: string }[]>(
      `SELECT f.id
       FROM flows f
       WHERE f.status=$1
         AND NOT EXISTS (SELECT 1 FROM nodes n WHERE n.flow_id=f.id
           AND n.status IN (${sqlMarks(QUIESCENCE_BLOCKING_NODE_STATUSES, nodeMarkStart)}))
         AND NOT EXISTS (SELECT 1 FROM jobs j WHERE j.flow_id=f.id
           AND j.status IN (${LIVE_JOB_STATUSES.map((_, i) => `$${jobMarkStart + i}`).join(', ')}))
         AND f.updated_at < now() - make_interval(secs => $${settleMark})`,
      FLOW_STATUS.ACTIVE,
      ...QUIESCENCE_BLOCKING_NODE_STATUSES,
      ...LIVE_JOB_STATUSES,
      FLOW_SETTLE_SECONDS
    );
    for (const f of candidates) {
      try {
        if (await this.lifecycle.completeIfQuiescent(f.id)) {
          await this.events.lifecycle(f.id, null, FLOW_COMPLETED_EVENT);
        }
      } catch (e: unknown) {
        await db.emitEvent(f.id, null, EVENT_KIND.ERROR, `lifecycle: ${e instanceof Error ? e.message : e}`);
      }
    }

    const healMarkStart = 3;
    const stuck = await db.prisma.$queryRawUnsafe<{ id: string }[]>(
      `SELECT f.id
       FROM flows f
       WHERE f.status IN ($1, $2)
         AND EXISTS (SELECT 1 FROM nodes n WHERE n.flow_id=f.id
           AND n.status IN (${sqlMarks(QUIESCENCE_BLOCKING_NODE_STATUSES, healMarkStart)}))`,
      FLOW_STATUS.DONE,
      FLOW_STATUS.FAILED,
      ...QUIESCENCE_BLOCKING_NODE_STATUSES
    );
    for (const f of stuck) {
      try {
        if (await this.lifecycle.reopenIfTerminal(f.id)) {
          await this.events.lifecycle(f.id, null, FLOW_REOPENED_EVENT);
        }
      } catch (e: unknown) {
        await db.emitEvent(f.id, null, EVENT_KIND.ERROR, `lifecycle: ${e instanceof Error ? e.message : e}`);
      }
    }
  }

  /**
   * The state walk: one SQL select over the flow's non-terminal nodes with
   * the lease/wait due-flags computed on DB-server time, dispatched to the
   * per-status handlers. A node's handler error is contained (event + next
   * node) — one bad row never aborts the pass.
   */
  private async reconcileNodeStates(flow: FlowRow): Promise<void> {
    const nodes = await db.prisma.$queryRawUnsafe<NodeStateView[]>(
      `SELECT id, node_key AS "nodeKey", status, attempt_id AS "attemptId",
          (lease_until IS NULL OR lease_until <= now()) AS "leaseExpired",
          (wait_until IS NOT NULL AND wait_until <= now()) AS "waitDue",
          (updated_at > now() - make_interval(secs => $2)) AS "recentlySettled"
       FROM nodes
       WHERE flow_id=$1 AND status IN ($3,$4,$5,$6,$7,$8)`,
      flow.id,
      RECENTLY_SETTLED_SECONDS,
      NODE_STATUS.RUNNING,
      NODE_STATUS.WAITING,
      NODE_STATUS.AWAITING_APPROVAL,
      NODE_STATUS.APPROVED,
      NODE_STATUS.DONE,
      NODE_STATUS.PENDING
    );
    for (const node of nodes) {
      try {
        if (node.status === NODE_STATUS.RUNNING) {
          // the walker only surfaces running nodes whose lease lapsed —
          // lease-current ones never reach a handler
          if (node.leaseExpired) await this.running.handle(flow, node);
          continue;
        }
        if (node.status === NODE_STATUS.WAITING) {
          await this.waiting.handle(flow, node);
          continue;
        }
        if (node.status === NODE_STATUS.AWAITING_APPROVAL) {
          await this.awaitingApproval.handle(flow, node);
          continue;
        }
        if (node.status === NODE_STATUS.APPROVED) {
          await this.approved.handle(flow, node);
          continue;
        }
        if (node.status === NODE_STATUS.DONE) {
          await this.done.handle(flow, node);
          continue;
        }
        if (node.status === NODE_STATUS.PENDING) {
          await this.pending.handle(flow, node);
        }
      } catch (e: unknown) {
        await db.emitEvent(flow.id, node.id, EVENT_KIND.ERROR, `reconcile: ${e instanceof Error ? e.message : e}`);
      }
    }
  }
}
