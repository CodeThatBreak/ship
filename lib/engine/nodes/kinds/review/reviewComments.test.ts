import { describe, expect, it } from 'vitest';
import { ValidationError } from '../../../../errors';
import { GitHostApiError } from '../../../ports/gitHostErrors';
import {
  findReconciledInlineHashes,
  isPermanentReviewPostFailure,
  parseReviewComments,
  pendingReviewComments,
  readPostedCommentHashes,
  reviewCommentPostHash,
  unionReviewLedger,
} from './reviewComments';
import { REVIEW_LEDGER_STATE } from './constants/ledger';

describe('parseReviewComments', () => {
  it('parses a fenced JSON array and validates items', () => {
    const text = 'Here are issues:\n```json\n[{"file":"a.ts","line":1,"body":"fix me"}]\n```';
    expect(parseReviewComments(text).comments).toEqual([{ file: 'a.ts', line: 1, body: 'fix me' }]);
  });

  it('rejects items without a non-empty body', () => {
    const out = parseReviewComments('[{"file":"a.ts","body":""}]');
    expect(out.comments).toHaveLength(0);
    expect(out.warning).toBeTruthy();
  });

  it('treats a valid empty array as a clean review, not a warning', () => {
    const out = parseReviewComments('```json\n[]\n```');
    expect(out.comments).toEqual([]);
    expect(out.warning).toBeUndefined();
  });

  it('warns when markdown brackets are not a valid comment array', () => {
    const out = parseReviewComments('See [link](url) for context.');
    expect(out.comments).toHaveLength(0);
    expect(out.warning).toContain('parseable JSON');
  });
});

describe('review comment idempotency hashes', () => {
  it('produces stable hashes per MR and comment body', () => {
    const h1 = reviewCommentPostHash(5, { body: 'x', file: 'f' }, 'inline');
    const h2 = reviewCommentPostHash(5, { body: 'x', file: 'f' }, 'inline');
    const h3 = reviewCommentPostHash(6, { body: 'x', file: 'f' }, 'inline');
    expect(h1).toBe(h2);
    expect(h1).not.toBe(h3);
  });

  it('reads postedHashes from artifact meta', () => {
    expect(readPostedCommentHashes(JSON.stringify({ postedHashes: ['a', 1, 'b'] }))).toEqual(['a', 'b']);
    expect(readPostedCommentHashes(null)).toEqual([]);
  });
});

describe('pendingReviewComments (T17 #1 — dedupe before cap)', () => {
  const c1 = { file: 'a.ts', line: 1, body: 'one' };
  const c2 = { file: 'b.ts', line: 2, body: 'two' };
  const c3 = { file: 'c.ts', line: 3, body: 'three' };

  it('a resumed review posts the remaining comments past the cap', () => {
    // c1 already posted in a previous run; cap 2 must not be consumed by c1
    const ledger = unionReviewLedger([{ postedHashes: [reviewCommentPostHash(5, c1, 'inline')] }]);
    expect(pendingReviewComments(5, [c1, c2, c3], 'inline', ledger, 2)).toEqual([c2, c3]);
  });

  it('permanently failed comments are deduped out before the cap too', () => {
    const ledger = unionReviewLedger([
      { hash: reviewCommentPostHash(5, c1, 'inline'), state: REVIEW_LEDGER_STATE.FAILED, reason: 'nope' },
    ]);
    expect(pendingReviewComments(5, [c1, c2, c3], 'inline', ledger, 2)).toEqual([c2, c3]);
  });

  it('intra-list duplicates collapse before the cap', () => {
    const ledger = unionReviewLedger([]);
    expect(pendingReviewComments(5, [c1, c1, c2], 'inline', ledger, 2)).toEqual([c1, c2]);
  });

  it('cap 0 means unlimited', () => {
    const ledger = unionReviewLedger([]);
    expect(pendingReviewComments(5, [c1, c2, c3], 'inline', ledger, 0)).toEqual([c1, c2, c3]);
  });
});

describe('unionReviewLedger (T17 #4 — legacy array + deltas)', () => {
  it('unions legacy postedHashes, posted deltas and failed deltas', () => {
    const ledger = unionReviewLedger([
      { postedHashes: ['legacy'] },
      { hash: 'p1', state: 'posted' },
      { hash: 'f1', state: 'failed', reason: 'bad anchor' },
      { hash: 1, state: 'posted' },
      'not json',
      null,
    ]);
    expect(ledger.posted).toEqual(new Set(['legacy', 'p1']));
    expect(ledger.failed).toEqual(new Map([['f1', 'bad anchor']]));
  });

  it('a hash recorded posted wins over a failed record', () => {
    const ledger = unionReviewLedger([
      { hash: 'x', state: 'failed', reason: 'r' },
      { hash: 'x', state: 'posted' },
    ]);
    expect(ledger.posted.has('x')).toBe(true);
    expect(ledger.failed.has('x')).toBe(false);
  });
});

describe('isPermanentReviewPostFailure (T17 #2)', () => {
  it('host validation failures (unanchorable inline comments) are permanent', () => {
    expect(isPermanentReviewPostFailure(new ValidationError('cannot anchor'))).toBe(true);
  });

  it('4xx refusals other than auth/rate-limit are permanent; 5xx and auth are not', () => {
    expect(isPermanentReviewPostFailure(new GitHostApiError('m', 'p', 422))).toBe(true);
    expect(isPermanentReviewPostFailure(new GitHostApiError('m', 'p', 400))).toBe(true);
    expect(isPermanentReviewPostFailure(new GitHostApiError('m', 'p', 503))).toBe(false);
    expect(isPermanentReviewPostFailure(new GitHostApiError('m', 'p', 401))).toBe(false);
    expect(isPermanentReviewPostFailure(new GitHostApiError('m', 'p', 429))).toBe(false);
  });

  it('unknown error shapes are transient (re-attempted on retry)', () => {
    expect(isPermanentReviewPostFailure(new Error('boom'))).toBe(false);
    expect(isPermanentReviewPostFailure('boom')).toBe(false);
  });
});

describe('findReconciledInlineHashes (T17 #3)', () => {
  it('matches an existing inline note by exact body + path + line', () => {
    const comment = { file: 'a.ts', line: 12, body: 'fix this' };
    const existing = [{ body: '**AI Review**\n\nfix this', path: 'a.ts', line: 12 }];
    expect(findReconciledInlineHashes(5, [comment], existing)).toEqual(
      new Set([reviewCommentPostHash(5, comment, 'inline')])
    );
  });

  it('does not match a different line or an unprefixed body', () => {
    const comment = { file: 'a.ts', line: 12, body: 'fix this' };
    expect(findReconciledInlineHashes(5, [comment], [{ body: '**AI Review**\n\nfix this', path: 'a.ts', line: 13 }])).toEqual(new Set());
    expect(findReconciledInlineHashes(5, [comment], [{ body: 'fix this', path: 'a.ts', line: 12 }])).toEqual(new Set());
  });

  it('consumes duplicates one-for-one (multiset)', () => {
    const comment = { file: 'a.ts', line: 12, body: 'fix this' };
    const oneCopy = [{ body: '**AI Review**\n\nfix this', path: 'a.ts', line: 12 }];
    // two identical pending comments, one existing note: the hash reconciles
    // once (set semantics) — both list entries share the hash, so both skip
    expect(findReconciledInlineHashes(5, [comment, comment], oneCopy)).toEqual(
      new Set([reviewCommentPostHash(5, comment, 'inline')])
    );
    expect(findReconciledInlineHashes(5, [comment], [])).toEqual(new Set());
  });
});
