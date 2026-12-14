import 'server-only';

/**
 * The push-failure taxonomy (resolve-external-branch design, F-R5..F-R10): one
 * classifier over the push stderr's captured output, shared by every push site
 * in the resolve cycle (finalize push, pre-run flush, re-push after repair).
 *
 * The checks run in a FIXED order — denied → rebase → hook → infra — because
 * non-fast-forward and permission-denied output both contain
 * `error: failed to push some refs`: testing the hook group first misroutes
 * both into the hook-fix turn. That generic line is not a hook signature, so
 * it alone degrades to `infra` (T19). Unrecognized text likewise degrades to
 * `infra` — the safe bucket: replies post, threads stay open, the next cycle
 * retries.
 */
import { DENIED_PATTERNS, HOOK_PATTERNS, REBASE_PATTERNS } from '../constants/hookPatterns';

/** The closed class vocabulary — one home, consumed via the object, never the raw string. */
export const PUSH_FAILURE_CLASSES = {
  DENIED: 'denied',
  REBASE: 'rebase',
  HOOK: 'hook',
  INFRA: 'infra',
} as const;

export type PushFailureClass = (typeof PUSH_FAILURE_CLASSES)[keyof typeof PUSH_FAILURE_CLASSES];

const matches = (patterns: readonly RegExp[], text: string): boolean => patterns.some(p => p.test(text));

/**
 * Classify a push failure's stderr. Never throws, never logs — the caller owns
 * both the event copy (via `finishNotes`) and the repair decision.
 */
export const classifyPushFailure = (stderr: string): PushFailureClass => {
  if (matches(DENIED_PATTERNS, stderr)) return PUSH_FAILURE_CLASSES.DENIED;
  if (matches(REBASE_PATTERNS, stderr)) return PUSH_FAILURE_CLASSES.REBASE;
  if (matches(HOOK_PATTERNS, stderr)) return PUSH_FAILURE_CLASSES.HOOK;
  return PUSH_FAILURE_CLASSES.INFRA;
};
