import 'server-only';

/**
 * T17: the review posting ledger's delta artifacts. One artifact per recorded
 * comment outcome (posted / failed) under this kind — each write is O(1)
 * instead of rewriting the full growing `postedHashes` array into a new
 * `review` artifact version after every post (O(N^2) bytes). Readers union
 * every delta with any legacy full-array ledger still riding a `review`
 * artifact's meta (see `unionReviewLedger` in `../reviewComments`).
 */
export const REVIEW_LEDGER_ARTIFACT_KIND = 'review_ledger';

/** The outcome one ledger delta records for a single comment hash. */
export const REVIEW_LEDGER_STATE = {
  /** the comment is on the MR (posted by a run, or reconciled as present) */
  POSTED: 'posted',
  /** the host permanently refused the comment — skipped on every retry */
  FAILED: 'failed',
} as const;
export type ReviewLedgerState = (typeof REVIEW_LEDGER_STATE)[keyof typeof REVIEW_LEDGER_STATE];

/** Upper bound on delta artifacts read back for one union (far above any
 *  realistic review's comment count; keeps the read bounded). */
export const REVIEW_LEDGER_READ_LIMIT = 5000;
