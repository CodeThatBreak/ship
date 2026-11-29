import "server-only";

/**
 * The reconcile matrix's recency window (DB-clock seconds): a node row
 * written within this window is freshly settled — the walk between a
 * terminal write and its follow-on effect's background enqueue (e.g. the
 * gate-off build's `done` → `afterSuccess` → `mr_create` enqueue) must not
 * false-positive as a stuck state. One poller tick is ~30s; a full window
 * covers a missed tick, after which either the live job exists (the journal
 * guard) or the failure is real.
 */
export const RECENTLY_SETTLED_SECONDS = 60;
