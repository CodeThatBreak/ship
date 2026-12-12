import 'server-only';

/**
 * A branch push failed on every available path (origin remote with the
 * user's credentials, then the token-authed HTTPS fallback when a repo URL
 * was supplied). `detail` is the underlying (already secret-redacted) git
 * error text; callers classify failures by pattern-matching it, so the
 * detail is embedded verbatim in the message.
 */
export class PushBranchError extends Error {
  constructor(
    readonly branch: string,
    readonly detail: string,
    readonly httpsFallbackAttempted: boolean
  ) {
    super(
      httpsFallbackAttempted
        ? `could not push branch "${branch}". Check VPN/network access to the git host and your git credentials (${detail})`
        : `git push failed for branch "${branch}": ${detail}`
    );
    this.name = 'PushBranchError';
  }
}
