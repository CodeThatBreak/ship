import 'server-only';

/**
 * The `jobs` table vocabulary (engine overhaul step 03, Invariant 7 —
 * target-architecture §3). Every kind here must have a dispatcher registered
 * in the worker's job sweep by the step that first enqueues it:
 *  - `webhook_delivery` — hooks routes + the GitLab webhook route (write-ahead
 *    insert, claim, dispatch, mark done — exactly-once across the crash window)
 *  - `schedule_fire` — the poller's template-schedule sweep enqueues; the
 *    handler fires and advances `schedule_next_at` in the same transaction as
 *    the job's completion
 *  - `wait_fire` — the durable wait sweep (step 03) claims and fires waits
 *    directly through the WaitStore instead of enqueueing jobs
 *  - `cancel` — the cancel-intent journal (step 06 task 4): written ahead of
 *    the remote cancel + finalize; the worker sweep's re-claim completes an
 *    interrupted cancel exactly as the inline path would
 *  - `mr_create` — the MR-creation journal (step 06 task 5): one job per
 *    branch target; a crash between the build approval and the persisted MR
 *    is healed by the re-claim's adopt path
 *  - `edge_advance` — the post-terminal follow-on journal (T06): the intent
 *    to run the afterSuccess/afterApproval effects and/or walk the template
 *    edges is written ahead of the dispatch, so a crash or transient error
 *    between a node's success terminal and its edge advance is re-driven by
 *    the sweep instead of stranding the chain
 *  - `flow_start` — the flow-start intent journal (T06): persisted at flow
 *    creation before the start walk is dispatched, so a crashed/rejected
 *    start is retried (and finally surfaced as a failed job) instead of
 *    leaving entry nodes `pending` forever
 */
export const JOB_KIND = {
  WEBHOOK_DELIVERY: 'webhook_delivery',
  SCHEDULE_FIRE: 'schedule_fire',
  WAIT_FIRE: 'wait_fire',
  CANCEL: 'cancel',
  MR_CREATE: 'mr_create',
  EDGE_ADVANCE: 'edge_advance',
  FLOW_START: 'flow_start',
} as const;

/**
 * What an `edge_advance` job re-drives (T06): the raw follow-on each journal
 * entry point owns — the full post-terminal dispatch, the plain edge walk,
 * or the after-approval dispatch. The sweep handler maps the mode back to
 * the engine's raw (unjournaled) method, so a re-drive never re-enqueues
 * the intent it is itself fulfilling.
 */
export const EDGE_ADVANCE_MODE = {
  POST_TERMINAL: 'post_terminal',
  ADVANCE: 'advance',
  AFTER_APPROVAL: 'after_approval',
} as const;

export type EdgeAdvanceMode = (typeof EDGE_ADVANCE_MODE)[keyof typeof EDGE_ADVANCE_MODE];

export type JobKind = (typeof JOB_KIND)[keyof typeof JOB_KIND];

export const JOB_STATUS = {
  QUEUED: 'queued',
  CLAIMED: 'claimed',
  DONE: 'done',
  FAILED: 'failed',
} as const;

export type JobStatus = (typeof JOB_STATUS)[keyof typeof JOB_STATUS];

/**
 * Retry budget: a failing job requeues with exponential backoff until the
 * attempt cap, then lands `failed` with a typed event — the "GitLab retries
 * forever" path dies here.
 */
export const JOB_LIMITS = {
  MAX_ATTEMPTS: 5,
  /** Claim lease: a `claimed` job whose lease lapses is reclaimable (crash recovery). */
  LEASE_SECONDS: 120,
  /** Lease heartbeat cadence while a handler runs: every LEASE_SECONDS/3 the
   *  owning dispatch re-extends `lease_until` (DB time), fenced on the claim's
   *  attempt token — a live long handler is therefore never reclaimable. */
  LEASE_HEARTBEAT_MS: 40_000,
  /** Per-handler supervision budget in the sweep: a handler that outlives it
   *  is failed through the fenced path and the sweep moves on, so one hung
   *  handler cannot stall the poller tick indefinitely. Generous against the
   *  longest legitimate dispatch (the `mr_create` commit-fix agent). */
  HANDLER_TIMEOUT_MS: 30 * 60_000,
  /** Requeue backoff base: `run_at = now() + BASE * 2^(attempts - 1)` seconds. */
  BACKOFF_BASE_SECONDS: 30,
  /** T24 retention: terminal (`done`/`failed`) jobs older than this many
   *  days are pruned by the poller tick. Safe because terminal writes free
   *  the dedup key in the same statement (T04 — `complete`/`finishFailed`/
   *  `failExhausted` all null `dedup_key`), so a terminal row owns no live
   *  intent; and 30 days is orders of magnitude beyond any webhook
   *  redelivery window, so deleting the row cannot resurrect a side effect
   *  a late redelivery would re-dispatch as a fresh enqueue. */
  TERMINAL_RETENTION_DAYS: 30,
  /** T24 retention batch bound: one prune deletes at most this many rows
   *  (one bounded DELETE per tick — never a long transaction). */
  RETENTION_BATCH_SIZE: 500,
} as const;

/** The commit-fix budget a hand-authored `mr_create` payload falls back to
 *  (the inline path always carries the build node's configured value). */
export const MR_CREATE_DEFAULTS = {
  MAX_COMMIT_FIX_ATTEMPTS: 2,
} as const;

/** The kinds with a dispatcher registered today (step 03; step 06 adds the
 *  cancel + MR-create journals). */
export const DISPATCHABLE_JOB_KINDS: readonly JobKind[] = [
  JOB_KIND.WEBHOOK_DELIVERY,
  JOB_KIND.SCHEDULE_FIRE,
  JOB_KIND.CANCEL,
  JOB_KIND.MR_CREATE,
  JOB_KIND.EDGE_ADVANCE,
  JOB_KIND.FLOW_START,
];
