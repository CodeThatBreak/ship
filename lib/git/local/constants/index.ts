import 'server-only';

import { GIT_FETCH_TIMEOUT_MS } from '../../commandExecutor/constants/index';

/** Timeout for the initial clone (ms) — a clone moves far more than a fetch. */
export const GIT_CLONE_TIMEOUT_MS = GIT_FETCH_TIMEOUT_MS * 8;

/** Attempts for the token-authed HTTPS push fallback (initial + one retry). */
export const PUSH_ATTEMPT_LIMIT = 2;

/** Max characters of the last push error embedded in the thrown message. */
export const PUSH_ERROR_DETAIL_MAX_LENGTH = 300;

/** Base branch assumed when the caller does not name one. */
export const DEFAULT_BASE_BRANCH = 'main';

/** Fetched ref of {@link DEFAULT_BASE_BRANCH}; first diff-anchor candidate. */
export const DEFAULT_BASE_REF = `origin/${DEFAULT_BASE_BRANCH}`;

/** Diff-anchor fallback when {@link DEFAULT_BASE_REF} does not resolve locally. */
export const FALLBACK_BASE_REF = 'origin/master';

/**
 * Fetch-error signatures that PROVE the named remote ref is absent (git's
 * `fatal: couldn't find remote ref <branch>` and equivalents) — matched
 * against the redacted fetch error text. A fetch failure matching none of
 * these is treated as unknown (network/auth/timeout), never as "absent" (T18):
 * only a confident absent signal may skip a push as branch-gone.
 */
export const REMOTE_BRANCH_ABSENT_PATTERNS: readonly RegExp[] = [
  /couldn'?t find remote ref/i,
  /remote ref .*does not exist/i,
  /remote branch .*not found/i,
];
