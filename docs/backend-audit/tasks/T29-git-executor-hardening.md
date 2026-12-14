# T29: Git executor hardening

- Priority: P2
- Size: S
- Depends on: none
- Findings: R5, R6

## Context

All git subprocesses go through `GitCommandExecutor` (`lib/git/commandExecutor`), which applies a timeout, a 50 MB buffer cap and secret redaction. Worktree setup runs install/setup commands through `lib/git/worktrees/setup/utils/runCommand.ts`.

## Problem

- **Lost exit code** (`gitCommandError.ts:16-28`): `GitCommandError.fromExecError` copies `killed`, `stderr`, `message` but drops the process exit `code`. `setPushAutoSetupRemote` (`worktrees.ts:407-421`) distinguishes "unset" (`git config --get` exits 1) from a read failure via `(e as { code?: unknown }).code`, which is always `undefined`. Consequence: the normal unset case is treated as a failure, `push.autoSetupRemote` is never set, and a warning is logged on every worktree creation.
- **No SIGKILL escalation** (`runCommand.ts:8-23,71-74`): on timeout/abort the process group gets a single `SIGTERM`; a command that traps or ignores it keeps running after DevFlow has moved on.

## Required change

1. Preserve `code` (and `signal`) on `GitCommandError`.
2. After a grace period, escalate to `process.kill(-pid, 'SIGKILL')`; also kill on close cleanup paths.

## Acceptance criteria

- [x] `push.autoSetupRemote` is set on worktree creation when unset.
- [x] A SIGTERM-ignoring setup command is killed.

## Tests

- Add a `GitCommandError.fromExecError` test asserting `code` is preserved.
- Add a runCommand test with a SIGTERM-trapping child (short timeout).
- `npx vitest run lib/git`
