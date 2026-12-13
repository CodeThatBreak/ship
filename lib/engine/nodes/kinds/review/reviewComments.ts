import 'server-only';

import { createHash } from 'node:crypto';
import { ValidationError } from '../../../../errors';
import { GitHostApiError } from '../../../ports/gitHostErrors';
import { extractJson } from '../../shared/extractJson';
import { REVIEW_LEDGER_STATE, type ReviewLedgerState } from './constants/ledger';
import { ReviewCommentsSchema, type ReviewCommentItem } from './schema';

/** The body prefix every posted review comment carries (the reconcile match
 *  key shared by the node and the publish verb — T17). */
export const REVIEW_NOTE_PREFIX = '**AI Review**\n\n';

export type ParseReviewCommentsResult = {
  comments: ReviewCommentItem[];
  /** Set when the agent text could not be parsed into a valid comment list.
   *  A valid `[]` (the prompt's "no findings" answer) is not a warning. */
  warning?: string;
};

/** Pull and validate review comments from agent output (CR-085). */
export const parseReviewComments = (text: string): ParseReviewCommentsResult => {
  const trimmed = (text ?? '').trim();
  if (!trimmed) {
    return { comments: [], warning: 'Review agent returned empty output. No comments posted.' };
  }
  const parsed = extractJson(trimmed);
  if (parsed == null) {
    return {
      comments: [],
      warning: 'Review output had no parseable JSON comment array.',
    };
  }
  const result = ReviewCommentsSchema.safeParse(parsed);
  if (!result.success) {
    return {
      comments: [],
      warning: 'Review JSON did not match the expected comment array shape.',
    };
  }
  // a valid `[]` is the contract's "no findings" answer (promptDefaults:
  // "If none, return []") — no warning, the node completes with 0 comments
  return { comments: result.data };
};

/** Stable idempotency key for one MR comment body (CR-086). */
export const reviewCommentPostHash = (
  mrIid: number,
  comment: ReviewCommentItem,
  style: 'inline' | 'summary'
): string => {
  const payload = JSON.stringify({
    mrIid,
    style,
    file: comment.file ?? null,
    line: comment.line ?? null,
    body: comment.body,
  });
  return createHash('sha256').update(payload).digest('hex');
};

/** One ledger delta, as persisted in a `review_ledger` artifact's meta. */
export type ReviewLedgerDelta = {
  hash: string;
  state: ReviewLedgerState;
  /** host failure detail for a `failed` delta (why the comment is skipped forever) */
  reason?: string;
  /** the host already held the comment — recorded by reconcile, not posted this run */
  reconciled?: boolean;
};

/** Parse one artifact meta as a ledger delta (null for anything else). */
export const readReviewLedgerDelta = (meta: unknown): ReviewLedgerDelta | null => {
  const obj = metaObjectOf(meta);
  if (!obj) return null;
  const hash = obj.hash;
  const state = obj.state;
  if (typeof hash !== 'string' || !hash) return null;
  if (state !== REVIEW_LEDGER_STATE.POSTED && state !== REVIEW_LEDGER_STATE.FAILED) return null;
  return {
    hash,
    state,
    ...(typeof obj.reason === 'string' && obj.reason ? { reason: obj.reason } : {}),
    ...(obj.reconciled === true ? { reconciled: true } : {}),
  };
};

/** The unioned posting ledger: hashes known on the MR, and hashes the host
 *  permanently refused (with the recorded reason). */
export type ReviewLedgerUnion = {
  posted: Set<string>;
  failed: Map<string, string>;
};

/**
 * Union every ledger source for one node: legacy full `postedHashes` arrays
 * and `failedHashes` entries on `review` artifact metas, plus one delta per
 * `review_ledger` artifact. A hash recorded both ways counts as posted (the
 * comment demonstrably reached the MR). Order-independent.
 */
export const unionReviewLedger = (metas: readonly unknown[]): ReviewLedgerUnion => {
  const posted = new Set<string>();
  const failed = new Map<string, string>();
  for (const meta of metas) {
    for (const hash of readPostedCommentHashes(meta)) posted.add(hash);
    const obj = metaObjectOf(meta);
    const failedHashes = obj?.failedHashes;
    if (Array.isArray(failedHashes)) {
      for (const entry of failedHashes) {
        if (typeof entry === 'string' && entry) failed.set(entry, failed.get(entry) ?? '');
        if (entry && typeof entry === 'object') {
          const e = entry as { hash?: unknown; reason?: unknown };
          if (typeof e.hash === 'string' && e.hash) {
            failed.set(e.hash, typeof e.reason === 'string' ? e.reason : '');
          }
        }
      }
    }
    const delta = readReviewLedgerDelta(meta);
    if (delta) {
      if (delta.state === REVIEW_LEDGER_STATE.POSTED) posted.add(delta.hash);
      else if (!failed.has(delta.hash)) failed.set(delta.hash, delta.reason ?? '');
    }
  }
  for (const hash of posted) failed.delete(hash);
  return { posted, failed };
};

/**
 * The comments still to post (T17 #1): dedupe FIRST — drop hashes already in
 * the ledger (posted or permanently failed) and intra-list duplicates — then
 * apply the `max_comments` cap to what remains. (Capping before deduping let
 * already-posted comments consume the cap on a resumed review.)
 */
export const pendingReviewComments = (
  mrIid: number,
  comments: readonly ReviewCommentItem[],
  style: 'inline' | 'summary',
  ledger: ReviewLedgerUnion,
  maxComments: number
): ReviewCommentItem[] => {
  const seen = new Set<string>();
  const pending = comments.filter(comment => {
    const hash = reviewCommentPostHash(mrIid, comment, style);
    if (seen.has(hash) || ledger.posted.has(hash) || ledger.failed.has(hash)) return false;
    seen.add(hash);
    return true;
  });
  return maxComments > 0 ? pending.slice(0, maxComments) : pending;
};

/** Whether a host post failure is permanent for this comment (T17 #2): an
 *  unanchorable/invalid inline comment (`ValidationError` from the host's
 *  position builder, or a 4xx refusal other than auth/rate-limit) will fail
 *  identically on every retry — the poisoned-comment case. Everything else
 *  (5xx, timeouts, auth, unknown shapes) is transient: not recorded, so a
 *  retry re-attempts it. */
export const isPermanentReviewPostFailure = (error: unknown): boolean => {
  if (error instanceof ValidationError) return true;
  if (error instanceof GitHostApiError) {
    const status = error.httpStatus;
    return status >= 400 && status < 500 && status !== 401 && status !== 403 && status !== 429;
  }
  return false;
};

/** One existing MR note as the reconcile reads it (structural — the host
 *  port's `HostComment` satisfies this). */
export type ExistingReviewNote = {
  body: string;
  path?: string | null;
  line?: number | null;
};

/**
 * Reconcile (T17 #3): the hashes of inline comments the host ALREADY holds —
 * exact body + path + line multiset match against the MR's existing thread
 * notes, consumed one-for-one so duplicate comments reconcile distinctly.
 * Covers the crash window between a host post landing and its ledger delta
 * persisting (inline comments only: plain MR notes do not surface through
 * the discussions listing, so they cannot be reconciled this way).
 */
export const findReconciledInlineHashes = (
  mrIid: number,
  comments: readonly ReviewCommentItem[],
  existing: readonly ExistingReviewNote[]
): Set<string> => {
  const available = new Map<string, number>();
  for (const note of existing) {
    const key = `${note.path ?? ''}\u0000${note.line ?? ''}\u0000${note.body}`;
    available.set(key, (available.get(key) ?? 0) + 1);
  }
  const reconciled = new Set<string>();
  for (const comment of comments) {
    const file = comment.file?.trim();
    if (!file || typeof comment.line !== 'number' || comment.line <= 0) continue;
    const key = `${file}\u0000${comment.line}\u0000${REVIEW_NOTE_PREFIX}${comment.body}`;
    const count = available.get(key) ?? 0;
    if (count <= 0) continue;
    available.set(key, count - 1);
    reconciled.add(reviewCommentPostHash(mrIid, comment, 'inline'));
  }
  return reconciled;
};

/** The parsed meta object (JSONB object or pre-Postgres serialized string). */
const metaObjectOf = (meta: unknown): Record<string, unknown> | null => {
  if (meta == null || meta === '') return null;
  try {
    const parsed = typeof meta === 'string' ? (JSON.parse(meta) as unknown) : meta;
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
};

export const readPostedCommentHashes = (meta: unknown): string[] => {
  if (meta == null || meta === '') return [];
  try {
    // artifact meta was a serialized JSON string pre-Postgres; the Json column
    // now surfaces it already-parsed — tolerate both (legacy meta blobs keep
    // their round-trip behavior)
    const metaObj = typeof meta === 'string' ? (JSON.parse(meta) as unknown) : meta;
    const postedHashes =
      metaObj && typeof metaObj === 'object' ? (metaObj as { postedHashes?: unknown }).postedHashes : undefined;
    if (!Array.isArray(postedHashes)) return [];
    return postedHashes.filter((h): h is string => typeof h === 'string');
  } catch {
    return [];
  }
};
