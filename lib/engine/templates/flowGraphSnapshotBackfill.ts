import 'server-only';

import { FlowGraphSnapshotBackfill } from './flowGraphSnapshotBackfill/flowGraphSnapshotBackfill';
import { templateStore } from './templateStore';

/**
 * Shared snapshot backfill (decision Q9 — plain module const): the once-per-
 * process guard is state confined to the module graph, so per-module-graph
 * copies cannot disagree (the `usageTracker` precedent). The class lives in
 * `flowGraphSnapshotBackfill/flowGraphSnapshotBackfill.ts` — class files are
 * pure (classFilePurity arch test); this module keeps the pin so the import
 * surface stays one level deep.
 */
export const flowGraphSnapshotBackfill = new FlowGraphSnapshotBackfill(templateStore);
