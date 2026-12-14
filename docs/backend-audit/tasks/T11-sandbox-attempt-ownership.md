# T11: Sandbox ownership by attempt

- Priority: P1
- Size: M
- Depends on: T05 (attempt fencing), T10 (node-scoped state)
- Findings: V2, SANDBOX-09

## Context

Sandboxes are durable rows (container id, node id, phases) managed by `SandboxManager` (`lib/engine/runtime/sandboxes/sandboxManager.ts`). A verify node provisions a sandbox, runs commands/fixes, then destroys it in `finally`.

## Problem

- Sandbox rows are keyed only by `nodeId` (`sandboxStore.ts:68-74`); `forNode` returns the newest row regardless of owner (`sandboxManager.ts:331-335`).
- A superseded verify run's `finally` (`lib/engine/nodes/kinds/verify/verifyNode.ts:616-631`) destroys "the node's" sandbox - which the successor may have adopted (`requireRunning` then throws `not_found`).
- `teardownPreviewSandbox` (`lib/engine/flow/flowManualRunService.ts:136-143`) has no node-status guard, so "Stop preview" can destroy a sandbox a run has since adopted.
- The superseded run also writes `verify_progress` unfenced (`verifyNode.ts:412,500,519,530`), clobbering the successor.
- The startup-only sandbox sweep (`sandboxSweeper.ts:99-123`) keeps sandboxes of `running` nodes even with expired leases, leaking quota until the next restart.

## Required change

1. Stamp `attempt_id` (and a preview marker) on sandbox rows; destroy/progress writes must be conditional on it.
2. Guard "stop preview" on node status.
3. Run the sandbox sweep periodically (or on node failure) and check lease liveness, not just status.

## Acceptance criteria

- [x] A superseded run cannot destroy or mutate its successor's sandbox/progress.
- [x] Stop preview cannot kill a running verification.
- [x] Crashed-node sandboxes are reclaimed without a worker restart.

## Tests

- Extend `lib/engine/nodes/kinds/verify/verifyNode.test.ts` (supersede test at :577-596) to assert the successor's sandbox survives.
- Add a sandbox sweeper test with an expired-lease running node.

## Notes

- Keep destroy best-effort and non-throwing; the ownership check decides what to destroy.
