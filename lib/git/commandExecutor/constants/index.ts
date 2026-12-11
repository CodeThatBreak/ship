import 'server-only';

/** Default timeout for a single git command (ms). */
export const GIT_COMMAND_TIMEOUT_MS = 200_000;

/** Timeout for fetch/push network ops (ms). */
export const GIT_FETCH_TIMEOUT_MS = 300_000;

/** Timeout for `git worktree add` (ms); per-repo override: `repos.worktree_timeout_ms`. */
export const GIT_WORKTREE_ADD_TIMEOUT_MS = 120_000;

/** Stdout/stderr buffer cap for a git command (bytes). */
export const MAX_GIT_BUFFER = 1024 * 1024 * 50;
