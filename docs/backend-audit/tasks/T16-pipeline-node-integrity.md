# T16: Pipeline node integrity

- Priority: P1
- Size: M
- Depends on: T05 (attempt fencing)
- Findings: P2, P3, P4, P5, P6, P7, P8

## Context

`PipelineNode` waits on a CI pipeline through `GateWaitLoop` (`lib/engine/nodes/kinds/pipeline/gateWaitLoop.ts`): it polls the head, may play manual jobs, can start bounded fix runs, and terminates on success/failure/timeout/watch mode. Progress (deadline, fix budget, fixed ids) is persisted in `gate_progress`.

## Problem

- **One-poll fix grace** (`gateWaitLoop.ts:128-131,152-159`): `fixWaitStart` is cleared on the first poll where any head pipeline exists, so `inFixGrace` is true for one iteration; the next iteration re-enters the fix branch for the same pipeline and increments `fixes` again. The F9 test only runs with budget 1, so it never reaches the second fix.
- **No episode identity** (`gateWaitLoop.ts:80-85`, `gateProgressStore.ts:28-44`): progress is never cleared on terminal and has no attempt identity; a crash after `markRunning` but before the first persist resumes the previous episode's expired deadline/spent budget.
- **Deadline skipped after fix** (`gateWaitLoop.ts:212-229` vs `290`): the deadline is checked only at the bottom of the loop; the failed-pipeline branch `continue`s after starting a fix, so fix agents start after timeout.
- **Unused config** (`schema.ts:11-12`): `PipelineInput.pipelineId` is never read by the loop.
- **Untyped cancel** (`gateWaitLoop.ts:91-92`): cancel/supersede throws a plain `Error('pipeline wait cancelled')`; `BgRunner` emits a red error and calls `failFromRunning` on a cancelled node.
- **Swallowed host errors** (`gateWaitLoop.ts:404-425`): `listPipelineJobs(...).catch(() => [])` and `playJob(...).catch(() => false)` hide persistent host failures until the deadline.
- **Blocking recovery** (`pipelineNode.ts:213-225,256-264`): `recover()` runs the entire remaining gate wait inline (up to `gate_timeout_min`), delaying recovery of every other node in the pass.

## Required change

1. Clear the fix grace only when the head id is not in `fixedIds`; never re-fix an already-fixed pipeline outside grace.
2. Store the run/attempt id in `GateProgress`; ignore/reset mismatched progress; clear on terminal.
3. Check the deadline at the top of the loop (or before the fix branch).
4. Honor `pipelineId` when selecting the watched pipeline, or remove the field.
5. Throw a typed superseded/skip error on cancel.
6. Emit a bounded warning on host errors instead of swallowing.
7. Resume the wait through the normal claim/trigger path instead of inline recovery (or bound it).

## Acceptance criteria

- [x] One failed pipeline triggers at most one fix run per fixed id.
- [x] A new gate episode never inherits an expired deadline or spent budget.
- [x] No fix run starts after the gate deadline.
- [x] Cancel is not reported as an error.
- [x] Recovery does not block the reconciler pass for the whole gate timeout. — PARTIAL (bounded, not seamless): `recover()` polls at most once (`GATE_RECOVERY_MAX_POLLS = 1`) then returns `manual`; a still-waiting gate resumes via user retry through the normal claim path (episode-scoped progress prevents inheriting the old deadline/budget). `RecoveryResult` has no running/requeue kind, so a seamless resume is not expressible without an ABI change. A fix agent started inside that one poll can still block for its own duration.

## Tests

- `GateWaitLoop` currently has no unit test: add one for grace, episode identity, deadline and cancel.
- Extend `pipelineGate*.test.ts` with budget > 1.
- `npx vitest run lib/engine/nodes/kinds/pipeline`

## Notes

- P1 (unfenced terminal) is fixed in T05; keep the call sites in mind when testing supersede.
