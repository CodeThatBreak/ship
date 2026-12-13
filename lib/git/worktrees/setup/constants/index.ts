import 'server-only';

/** Timeout for a hub→worktree directory copy (ms). */
export const COPY_TIMEOUT_MS = 120_000;

/** Cap on captured setup-command output (only the tail surfaces in errors). */
export const COMMAND_OUTPUT_TAIL_CHARS = 500;

/** Grace after SIGTERM before SIGKILLing a timed-out/aborted setup command (ms). */
export const RUN_COMMAND_KILL_GRACE_MS = 5_000;
