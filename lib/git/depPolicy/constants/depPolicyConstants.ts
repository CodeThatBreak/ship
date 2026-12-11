import 'server-only';

/**
 * Default untracked-config sync: config surfaces the worktree needs but git
 * doesn't carry. Overridable per repo via `syncPaths`.
 */
export const DEFAULT_SYNC_GLOBS = ['.env*', '*.rc'];

/** Warm-build caches copied from the hub when present (best-effort; misses fine). */
export const COMMON_CACHE_DIRS = ['.turbo', '.nx', '.next', 'target', '__pycache__'];

/** Default bounded execution for a dep-setup command (10 min). */
export const DEFAULT_SETUP_TIMEOUT_MS = 600_000;

/** Directories never walked for config/shared matching. */
export const SKIP_WALK_DIRS = new Set(['.git', 'node_modules']);
