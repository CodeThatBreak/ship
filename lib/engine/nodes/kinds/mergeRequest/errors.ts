import 'server-only';

/**
 * MR-creation failure that an agent can plausibly fix in the build step —
 * a push rejected as hook/rebase by `classifyPushFailure` (pre-push/
 * pre-receive hooks, remote-ahead). Denied/infra push failures and
 * network/auth/API failures are thrown as plain Errors, so the journaled
 * `mr_create` job requeues with backoff instead of running commit-fix.
 */
export class CommitError extends Error {
  constructor(
    message: string,
    readonly detail: string
  ) {
    super(message);
    this.name = 'CommitError';
  }
}

/** Distinguishes MR-creation failures from later pipeline/review failures. */
export class MrCreationFailed extends Error {
  constructor(
    message: string,
    override readonly cause?: unknown
  ) {
    super(message);
    this.name = 'MrCreationFailed';
  }
}
