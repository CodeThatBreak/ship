import 'server-only';

import { GitCredentialHygiene } from '../../credentialHygiene';

export class GitCommandError extends Error {
  constructor(
    message: string,
    readonly args: readonly string[],
    readonly killed = false,
    readonly stderr = '',
    readonly code: number | string | null = null,
    readonly signal: string | null = null
  ) {
    super(message);
    this.name = 'GitCommandError';
  }

  static fromExecError(args: readonly string[], e: unknown, redactSecrets: readonly string[] = []): GitCommandError {
    const err = (typeof e === 'object' && e !== null ? e : {}) as {
      killed?: boolean;
      stderr?: unknown;
      message?: unknown;
      code?: unknown;
      signal?: unknown;
    };
    const stderr = GitCredentialHygiene.redactSecrets(String(err.stderr ?? '').trim(), redactSecrets);
    const killed = !!err.killed;
    // Preserve the exit code (e.g. `git config --get` exit 1 = unset) and the
    // terminating signal so callers can distinguish expected outcomes.
    const code = typeof err.code === 'number' || typeof err.code === 'string' ? err.code : null;
    const signal = typeof err.signal === 'string' ? err.signal : null;
    const tail = stderr.slice(-500);
    const cmd = GitCredentialHygiene.redactSecrets(`git ${args.join(' ')}`, redactSecrets);
    const rawMsg = GitCredentialHygiene.redactSecrets(String(err.message ?? e), redactSecrets);
    const base = killed ? `${cmd} timed out` : `${cmd} failed (${rawMsg})`;
    return new GitCommandError(tail ? `${base}. ${tail}` : base, args, killed, stderr, code, signal);
  }
}
