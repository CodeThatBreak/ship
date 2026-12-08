import 'server-only';

import { Prisma } from '@prisma/client';
import { db } from '../../../db/app';
import type { TemplateStore } from '../templateStore/templateStore';

/**
 * One-time idempotent backfill of legacy flow rows that predate graph
 * snapshots (flow-lifecycle plan §2.1 — the `usageTracker.backfillCosts()`
 * precedent): each pending row (`template_graph IS NULL AND template_id IS
 * NOT NULL`) goes through the write-through `TemplateStore.graphForFlow`,
 * which reads the live graph and persists it in one transaction. Flows
 * without a templateId (the SDLC-template fallback) need no snapshot — they
 * keep the live-template read by design. Fired fire-and-forget from
 * `Reconciler.reconcileFlow`, once per process.
 */
export class FlowGraphSnapshotBackfill {
  /** one-shot guard: the snapshot backfill only needs to run once per process */
  private backfilled = false;

  constructor(private readonly store: Pick<TemplateStore, 'graphForFlow'>) {}

  async backfillFlowGraphSnapshots(): Promise<void> {
    if (this.backfilled) return;
    this.backfilled = true;
    const pending = await db.prisma.flow.findMany({
      // `equals: DbNull` = the column IS NULL on the row (a plain `null`
      // means the JSON value null, which the snapshot column never stores)
      where: { templateGraph: { equals: Prisma.DbNull }, templateId: { not: null } },
      select: { id: true },
    });
    for (const f of pending) {
      try {
        await this.store.graphForFlow(f.id);
      } catch {
        // the row keeps its live-template fallback — the next process start
        // retries it; one bad row never aborts the backfill
      }
    }
  }
}
