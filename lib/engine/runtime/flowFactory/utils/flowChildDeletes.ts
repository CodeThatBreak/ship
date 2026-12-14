import 'server-only';

import type { Prisma } from '@prisma/client';

/**
 * Delete one flow's owned child rows in FK-safe order (children before
 * `flows`). The raw era's dynamic `DELETE FROM ${table}` loop becomes an
 * explicit, ordered list of typed `deleteMany` calls — the order mirrors
 * `FLOW_CHILD_TABLES` (`lib/engine/constants/flowChildTables.ts`, kept in
 * sync with `scripts/lib/seed-db.mjs`), extended by the two non-FK-shaped
 * children below (T25): `jobs` (no FK to flows — nothing would block or
 * cascade, so rows must go explicitly or work survives the flow) and
 * legacy `hook_deliveries` (FK RESTRICT to hooks — must go before the
 * hook delete or the whole transaction rolls back). The legacy table has
 * no writers left (delivery dedup is the jobs `dedupKey` write-ahead);
 * rows from old deployments are still removed by hook id here.
 */
export const deleteFlowChildRows = async (tx: Prisma.TransactionClient, flowId: string): Promise<void> => {
  await tx.planStep.deleteMany({ where: { flowId } });
  await tx.event.deleteMany({ where: { flowId } });
  await tx.message.deleteMany({ where: { flowId } });
  await tx.run.deleteMany({ where: { flowId } });
  await tx.artifact.deleteMany({ where: { flowId } });
  await tx.comment.deleteMany({ where: { flowId } });
  await tx.branch.deleteMany({ where: { flowId } });
  await tx.node.deleteMany({ where: { flowId } });
  await tx.job.deleteMany({ where: { flowId } }); // durable queue rows die with the flow (no FK cascade exists)
  const hookIds = (await tx.hook.findMany({ where: { flowId }, select: { id: true } })).map(h => h.id);
  if (hookIds.length > 0) {
    await tx.hookDelivery.deleteMany({ where: { hookId: { in: hookIds } } });
  }
  await tx.hook.deleteMany({ where: { flowId } }); // flow-bound inbound webhooks (wait_for nodes)
  await tx.sandbox.deleteMany({ where: { flowId } }); // rows die with the flow (the sweeper destroyed the containers first)
};
