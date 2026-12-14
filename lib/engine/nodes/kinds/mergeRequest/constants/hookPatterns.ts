import 'server-only';

/**
 * Push-rejection signatures that mark an MR-creation failure as repairable code
 * state.
 *
 * NOTE for the resolve push taxonomy: non-fast-forward AND permission-denied
 * git output both contain `error: failed to push some refs`, so
 * `classifyPushFailure` must test `DENIED_PATTERNS` and `REBASE_PATTERNS`
 * BEFORE this group (the ordering is the misclassification fix). The generic
 * `failed to push some refs` line is deliberately NOT a hook signature here:
 * every rejected push prints it, so on its own it classifies `infra` (the
 * safe bucket) and never selects a commit-fix/repair turn (T19).
 */
export const HOOK_PATTERNS = [
  /pre-receive/i,
  /pre-push/i,
  /hook declined/i,
  /push declined/i,
  /rejected.*hook/i,
  /hook.*reject/i,
  /! \[remote rejected\]/i,
];

/**
 * Server-side push-rights rejections (`classifyPushFailure`'s `denied` class).
 * Deliberately NOT the SSH `Permission denied (publickey)` signature: a
 * credential-env failure is `infra` (the next cycle retries), while `denied`
 * means "the host says this account may not push to this branch".
 */
export const DENIED_PATTERNS = [
  /you are not allowed to push code/i,
  /protected branch/i,
  /not allowed to force push/i,
  /GH006: protected branch update failed/i,
];

/** Remote-ahead rejections (`classifyPushFailure`'s `rebase` class) — pinned against captured git output. */
export const REBASE_PATTERNS = [/non-fast-forward/i, /tip of your current branch is behind/i, /fetch first/i];
