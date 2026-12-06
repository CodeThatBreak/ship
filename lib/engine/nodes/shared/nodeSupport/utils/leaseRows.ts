import 'server-only';

import { db } from '../../../../../db/app';
import { NODE_LEASE_SECONDS, RUN_LEASE_SECONDS } from '../../../../constants/leases';

/**
 * Durable-lease row stamps for node support (step 03, Invariant 2): the
 * interval-arithmetic `lease_until` extensions the heartbeat issues.
 * `NodeSupport` delegates to these; the raw statements are contained here
 * (DB-clock interval arithmetic has no Prisma equivalent) and touch
 * `lease_until` ONLY — never `status`/`attempt_id`.
 */

/** The node half of the heartbeat: a `running` node is alive while
 *  `nodes.lease_until > now()`. The stamp is interval arithmetic on
 *  DB-server time (`make_interval` has no Prisma equivalent). */
export const stampNodeLease = async (nodeId: string): Promise<void> => {
  await db.prisma.$executeRawUnsafe(
    `UPDATE nodes SET lease_until = now() + make_interval(secs => $1) WHERE id=$2`,
    NODE_LEASE_SECONDS,
    nodeId
  );
};

/** The run half: `runs.lease_until > now()` while the agent runs. */
export const stampRunLease = async (runRef: string): Promise<void> => {
  await db.prisma.$executeRawUnsafe(
    `UPDATE runs SET lease_until = now() + make_interval(secs => $1) WHERE run_ref=$2`,
    RUN_LEASE_SECONDS,
    runRef
  );
};
