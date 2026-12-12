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
