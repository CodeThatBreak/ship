import 'server-only';

/**
 * T24 due-wait sweep bounds: one `sweepDueWaits` call fires at most
 * `BATCH_SIZE` due waits (earliest `wait_until` first, matching the
 * partial index `idx_nodes_waiting_due`). A backlog drains over
 * successive poller ticks (30 s) instead of one tick running unbounded —
 * the next tick's sweep picks up the remainder. Mirrors the job sweep's
 * per-tick bound (`JobQueue.SWEEP_MAX`).
 */
export const WAIT_SWEEP_LIMITS = {
  BATCH_SIZE: 50,
} as const;
