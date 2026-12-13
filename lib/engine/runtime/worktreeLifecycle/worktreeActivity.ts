import 'server-only';

import { db } from '../../../db/app';
import type { EventMeta } from '../../../db/types/eventMeta';
import { ACTIVITY_GROUP } from '@/constants/events';
import { NODE_LEASE_SECONDS } from '../../constants/leases';

/**
 * WorktreeActivity — lifecycle-event attribution and the warm-up lease
 * heartbeat for the worktree lifecycle (engine §1 runtime services; supports
 * Invariant 2 — liveness is `lease_until > now()`).
 *
 * Invariants:
 * - Events routed to a node carry the node's `node_key`, never the row id
 *   (the activity feed joins on nodeKey).
 * - Every ensure-step activity extends the attributed node's lease, because a
 *   first-checkout ensure (`git worktree add` + bounded deps copy) runs for
 *   minutes with no agent run row yet — without the heartbeat the reconciler
 *   fails the live node once the claim's initial lease budget lapses.
 *
 * Must-never: never stamp a stranger's node — nodeKey is resolved from the
 * flow's own rows only; never emit a lease heartbeat without node
 * attribution (flow-level events must not extend arbitrary leases).
 */
export class WorktreeActivity {
  /** Resolve feed routing key from a node row id (never use the row id as nodeKey). */
  async nodeKeyFor(flowId: string, nodeId: string | null | undefined): Promise<string | undefined> {
    return (await this.nodeRowFor(flowId, nodeId))?.nodeKey;
  }

  /**
   * The data + meta for a worktree lifecycle event, resolved in ONE node
   * lookup. `data` carries the caller's extra fields and the attributed
   * nodeKey (when one exists) — feed routing, not grouping. The activity
   * group and the node's attempt id ride the event's `meta` columns
   * (`activityGroup` / `attemptId`, docs/plans/event-codes-plan.md) — no
   * dual-write into `data`. `meta` is returned under the same gating as
   * `data`: whenever a payload would have been emitted, `undefined` otherwise.
   */
  async lifecycle(
    flowId: string,
    nodeId: string | null | undefined,
    extra?: Record<string, unknown>
  ): Promise<{ data: Record<string, unknown> | undefined; meta: EventMeta | undefined }> {
    const row = await this.nodeRowFor(flowId, nodeId);
    const nodeKey = row?.nodeKey;
    if (!nodeKey && !extra) return { data: undefined, meta: undefined };
    const attemptId = row?.attemptId;
    return {
      data: {
        ...(extra ?? {}),
        ...(nodeKey ? { nodeKey } : {}),
      },
      meta: { activityGroup: ACTIVITY_GROUP.WORKTREE, ...(attemptId ? { attemptId } : {}) },
    };
  }

  /** The attributed node row's routing key + attempt id (the flow's own rows only). */
  private async nodeRowFor(
    flowId: string,
    nodeId: string | null | undefined
  ): Promise<{ nodeKey: string; attemptId: string | null } | null> {
    if (!nodeId) return null;
    return db.prisma.node.findFirst({
      where: { id: nodeId, flowId },
      select: { nodeKey: true, attemptId: true },
    });
  }

  /**
   * Warm-up lease heartbeat: extend the attributed node's `lease_until` each
   * time an ensure step emits activity. A first-checkout ensure (`git worktree
   * add` + the bounded deps copy) runs for minutes with no agent run row yet,
   * and the reconciler's liveness test is `lease_until > now()` (step 03,
   * Invariant 2) — without these extensions the reconciler fails the live
   * node once the claim's initial lease budget lapses.
   */
  async touchNode(flowId: string, nodeId: string | null | undefined): Promise<void> {
    if (!nodeId) return;
    await this.stampNodeLease(flowId, nodeId);
  }

  /**
   * Lease invariant (step 03, Invariant 2): a live node satisfies
   * `nodes.lease_until > now()` evaluated on the DB-server clock. The stamp is
   * interval arithmetic on DB time (`now() + make_interval`) — kept raw like
   * every other lease stamp (nodeSupport's stampNodeLease/stampRunLease,
   * jobQueue's claims), never app-server `Date.now()`. Raw-SQL containment
   * list (same rule as `lib/engine/runtime/jobs/jobQueue.ts`): this file is on
   * the containment list the Task 12 lint rule allowlists. The `flow_id`
   * guard keeps the never-stamp-a-stranger's-node invariant.
   */
  private async stampNodeLease(flowId: string, nodeId: string): Promise<void> {
    await db.prisma.$executeRawUnsafe(
      `UPDATE nodes SET lease_until = now() + make_interval(secs => $1) WHERE id=$2 AND flow_id=$3`,
      NODE_LEASE_SECONDS,
      nodeId,
      flowId
    );
  }
}
