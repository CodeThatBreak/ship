import 'server-only';

import { FLOW_STATUS } from '@/constants/flow';
import { db } from '../../../db/app';
import type { Database, QueryExecutor } from '../../../db/database';
import { sqlMarks } from '../transitions/utils/transitionLookup';
import { LIVE_JOB_STATUSES, QUIESCENCE_BLOCKING_NODE_STATUSES } from './constants/flowLifecycle';

/**
 * The conditional pending fence's read (T07): true when the flow holds a
 * startable `pending` node (trigger auto, or debounced-comments) whose join
 * is already satisfied — work the engine can start right now, stranded by a
 * lost advance/start. Injected from composition (the engine's staging
 * cluster owns join evaluation); absent ⇒ the status fence alone decides
 * (bare-authority unit constructions keep the pre-T07 behavior).
 */
export interface StartablePendingCheck {
  hasStartablePendingNode(flowId: string): Promise<boolean>;
}

/**
 * FlowLifecycleAuthority — the flow-row status writer (flow-lifecycle plan
 * §1.1): two CAS methods, each a SINGLE conditional UPDATE over `flows.status`
 * with DB-clock stamps (`updated_at=now()` — never app time). The statements
 * are the sanctioned raw-SQL exception (the orm-migration containment list:
 * the quiescence from-set + double `NOT EXISTS` fencing has no Prisma
 * query-API equivalent) on Task 12's lint allowlist.
 *
 * `completeIfQuiescent` — the ONLY automatic writer of `flows.status = 'done'`
 * (decision 3): the fence re-checks at WRITE time (INV-F2), so a node claim or
 * job enqueue landing between a candidate read and this UPDATE cannot be
 * missed — the `NOT EXISTS` sub-selects ride the same statement as the write.
 *
 * `reopenIfTerminal` — the re-open door (INV-F3): the TransitionAuthority's
 * choke point calls it on the SAME client/tx as every node CAS that lands a
 * blocking status; a terminal flow found holding in-flight work re-opens
 * `active`. Never throws on zero rows — a no-op re-open is the common case.
 *
 * Must never: write `nodes.status` (TransitionAuthority's alone — the
 * dependency points one way only), emit events or invent event kinds (the
 * Stage 1.3 reconciler passes own the announcements), throw when the CAS
 * misses, or accept a flow status outside the PG enum (`active`/`done`/
 * `failed`/`skipped` — `skipped` stays reserved, written by nobody).
 *
 * Construction: `lib/composition` (decision Q9) — constructor-injected into
 * `TransitionAuthority` and (Stage 1.3) the reconciler.
 */
export class FlowLifecycleAuthority {
  constructor(
    private readonly database: Database = db,
    private readonly pendingCheck?: StartablePendingCheck
  ) {}

  /** The T07 fence read: a startable `pending` node with a satisfied join
   *  keeps the flow active (false when no checker is wired). */
  async hasStartablePendingNode(flowId: string): Promise<boolean> {
    if (!this.pendingCheck) return false;
    return this.pendingCheck.hasStartablePendingNode(flowId);
  }

  /**
   * Complete an active flow whose work has settled: zero nodes in
   * {@link QUIESCENCE_BLOCKING_NODE_STATUSES}, zero jobs in
   * {@link LIVE_JOB_STATUSES}, and — T07 — no startable `pending` node with a
   * satisfied join (a lost advance must re-drive, never complete around the
   * node it stranded; a dormant manual `pending` still does not block).
   * Returns true only when THIS call's fenced write landed the `done` —
   * false when the flow was already terminal or grew work between the
   * caller's candidate read and here (INV-F2). `tx` joins a caller's open
   * transaction; the pending check reads committed state, so it is skipped
   * inside a caller transaction (the SQL fences still ride the UPDATE).
   */
  async completeIfQuiescent(flowId: string, tx?: QueryExecutor): Promise<boolean> {
    if (!tx && (await this.hasStartablePendingNode(flowId))) return false;
    const client = tx ?? this.database.prisma;
    const nodeMarkStart = 4;
    const jobMarkStart = nodeMarkStart + QUIESCENCE_BLOCKING_NODE_STATUSES.length;
    const updated = await client.$queryRawUnsafe<{ id: string }[]>(
      `UPDATE flows SET status=$1, updated_at=now()
       WHERE id=$2 AND status=$3
         AND NOT EXISTS (SELECT 1 FROM nodes n WHERE n.flow_id=$2
           AND n.status IN (${sqlMarks(QUIESCENCE_BLOCKING_NODE_STATUSES, nodeMarkStart)}))
         AND NOT EXISTS (SELECT 1 FROM jobs j WHERE j.flow_id=$2
           AND j.status IN (${LIVE_JOB_STATUSES.map((_, i) => `$${jobMarkStart + i}`).join(', ')}))
       RETURNING id`,
      FLOW_STATUS.DONE,
      flowId,
      FLOW_STATUS.ACTIVE,
      ...QUIESCENCE_BLOCKING_NODE_STATUSES,
      ...LIVE_JOB_STATUSES
    );
    return updated.length > 0;
  }

  /**
   * Re-open a terminal flow (`done`/`failed`) to `active`: the write-side
   * half of "work started ⇒ flow active" (INV-F3) and the heal pass's target
   * write (INV-F4, Stage 1.3). Returns false when the flow was not terminal —
   * the expected no-op for every call on an already-`active` flow. `tx` joins
   * a caller's open transaction (the choke point rides the node CAS's tx).
   */
  async reopenIfTerminal(flowId: string, tx?: QueryExecutor): Promise<boolean> {
    const client = tx ?? this.database.prisma;
    const updated = await client.$queryRawUnsafe<{ id: string }[]>(
      `UPDATE flows SET status=$1, updated_at=now()
       WHERE id=$2 AND status IN ($3, $4)
       RETURNING id`,
      FLOW_STATUS.ACTIVE,
      flowId,
      FLOW_STATUS.DONE,
      FLOW_STATUS.FAILED
    );
    return updated.length > 0;
  }
}
