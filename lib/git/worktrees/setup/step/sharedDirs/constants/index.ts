import 'server-only';

/** Path segments that must never be symlinked into a worktree. */
export const DENIED_SHARED_DIR_SEGMENTS = new Set(['node_modules', '.git']);
