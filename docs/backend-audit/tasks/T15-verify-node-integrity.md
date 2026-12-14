# T15: Verify node integrity

- Priority: P1
- Size: M
- Depends on: T05 (fencing), T11 (sandbox ownership)
- Findings: V1, V3, V5, V6

## Context

`VerifyNode` (`lib/engine/nodes/kinds/verify/verifyNode.ts`) provisions a worktree + sandbox, runs commands/preview/agent attempts, optionally runs a fix agent, and publishes a terminal. Progress (deadline, fix budget, phase) is persisted in `verify_progress`.

## Problem

- **Unretryable timeout** (`verifyNode.ts:379-387` + `verifyProgressStore.ts:46-58`): an elapsed durable deadline is never cleared on a failed terminal; every retry reloads it and fails instantly without provisioning. `reset()` only runs on passed/watch terminals (`verifyNode.ts:442,459`). Changing `timeout_ms` does not help - `deadlineAt` is absolute. The message says "Retry the verify node", which cannot succeed.
- **Stale output** (`verifyCommandRunner.ts:129-144` + `verifyNode.ts:513`, `verifyVocabulary.ts:15`): `$DEVFLOW_OUTPUT` is a fixed path never removed before an attempt; after a fix + `docker restart`, attempt 2 can `cat` attempt 1's report and fabricate a pass.
- **Restart exit code** (`dockerSandboxHost.ts:191-193` via `sandboxManager.ts:323-326`): `restart()` ignores `runDocker`'s exit code; a failed restart is silent and `awaitNodeHealthy` can pass against the un-restarted app.
- **Docker CLI limits** (`dockerCli.ts:34-40,48-56`): no explicit output cap (execa default 100 MB), `MaxBufferError` is relabelled `SandboxError('unavailable', 'docker failed to launch...')`, and a timeout kills only the docker CLI, not the process in the container.

## Required change

1. Re-arm the deadline on a timeout terminal or on retry when `deadlineAt <= now()`; stop telling users to retry when retry cannot work.
2. Remove `$DEVFLOW_OUTPUT` before each attempt (or use a per-attempt path).
3. Check `exitCode !== 0` in `restart()` and throw `SandboxError`.
4. Set an explicit `maxBuffer`, map overflow to a distinct typed error, and document/handle that `docker exec` has no process-group kill (destroy/restart promptly on timeout).

## Acceptance criteria

- [x] Retrying a timed-out verify re-arms the deadline and actually runs.
- [x] A stale `$DEVFLOW_OUTPUT` can never produce a pass.
- [x] A failed container restart fails the step loudly.
- [x] Oversized docker output yields a typed error, not "docker not installed".

## Tests

- Extend `verifyNode.test.ts` (the resume test at :372-384 pins the current broken behavior - update it) and `verifyCommandRunner` tests.
- `npx vitest run lib/engine/nodes/kinds/verify lib/engine/runtime/sandboxes`

## Notes

- V2 (sandbox ownership) is T11; the heartbeat rejection is T01.
- Required change 4 is PARTIAL on the timeout half: `docker exec` timeouts SIGKILL only the CLI (no process-group kill available); `timedOut` surfaces on the typed result and the verify lifecycle destroys/restarts the container at its terminals. No new throw on exec timeout (watch-mode/tool contracts consume `timedOut`). See `dockerCli.ts` header.
- Fix budget/phase are already persisted before each fix run - keep that property.
