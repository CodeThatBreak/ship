import 'server-only';

import { UpstreamError, ValidationError } from '../../errors';

/** Typed errors for the agent port (target-architecture §12): lookup failures, run timeouts and the missing-workspace validation — what the agent runner surface can reject with, nothing more. Route handlers map them; never throw these outside the agent path. */
export class AgentRunLookupError extends UpstreamError {
  constructor(
    message: string,
    readonly runId: string,
    readonly agentId?: string
  ) {
    super(message);
  }
}

/**
 * An agent run exceeded its deadline — a stalled cloud stream (idle or
 * wall-clock), a stalled run probe, a local agent host that never posted
 * `started`, or a local run over its configured timeout. The run may still
 * be alive remotely; the caller treats it as failed and lets
 * reconcile/retry decide. `runId` is empty only when the local start
 * handshake timed out before any run id existed.
 */
export class AgentRunTimeoutError extends UpstreamError {
  constructor(
    readonly runId: string,
    readonly timeoutMs: number
  ) {
    super(`Agent run ${runId ? `${runId} ` : ''}timed out after ${timeoutMs}ms`);
  }
}

/**
 * The local agent host child process died without delivering a result — the
 * run is gone with it; the caller treats it as failed and reconcile/retry
 * decides what happens next. Fires both for a crash mid-run and for a child
 * that died before posting `started` (runId null then, so the host's
 * createRun rejects with this same error).
 */
export class AgentHostExitError extends UpstreamError {
  constructor(
    readonly runId: string | null,
    readonly exitCode: number | null,
    readonly signal: string | null
  ) {
    super(
      `Local agent host process ${runId ? `for run ${runId} ` : ''}exited without a result ` +
        `(code=${exitCode ?? '?'}, signal=${signal ?? 'none'})`
    );
  }
}

/** A local agent run was requested without a workspace path — configuration error, surfaced before any run starts. */
export class AgentRunWorkspaceError extends ValidationError {
  constructor() {
    super('Local agent runs require a workspace path (cwd or workspace)');
  }
}

/**
 * The local agent run was pinned to a branch (`AgentStartSpec.startingRef`)
 * that could not be checked out in the workspace — the run would silently
 * start on whatever ref the workspace already had on (the wrong-work failure
 * class), so it is refused instead.
 */
export class AgentBranchCheckoutError extends UpstreamError {
  constructor(
    readonly branch: string,
    readonly workspace: string,
    readonly lastCause: unknown
  ) {
    const detail = lastCause instanceof Error ? lastCause.message : String(lastCause);
    super(`could not check out branch "${branch}" in ${workspace}, refused to start on the wrong ref, ${detail}`);
  }
}
