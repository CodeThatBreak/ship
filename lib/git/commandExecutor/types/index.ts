import 'server-only';

/** Result of one bounded git execution. */
export interface GitCommandResult {
  stdout: string;
  stderr: string;
}

/** Per-call overrides for one bounded git execution. */
export interface GitCommandExecutorOpts {
  /** Kill the git subprocess after this many ms. */
  timeout?: number;
  /** Stdout/stderr buffer cap in bytes. */
  maxBuffer?: number;
  /** Extra env merged over `process.env` for this call. */
  env?: Record<string, string>;
  /** Secret values masked from the command line, stderr tail, and error message. */
  redactSecrets?: readonly string[];
}
