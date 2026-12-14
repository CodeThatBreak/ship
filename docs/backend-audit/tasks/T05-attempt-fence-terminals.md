# T05: Attempt-fence every terminal write

- Priority: P1
- Size: M
- Depends on: T01 (error containment makes failures visible instead of crashing)
- Findings: TR-05, TR-06, P1, R6, BUILD-8, PLAN-1, N-13

## Context

`TransitionAuthority` (`lib/engine/runtime/transitions/nodeTransitions.ts`) is the only writer of node status. A run is identified by an `attempt_id` stamped at claim time. A terminal write is correct only if it is fenced on that attempt token: otherwise a superseded run (cancel + retry) can overwrite the newer attempt's status/output and clear its token.

## Problem

- `apply()` / `failFromRunning()` (`nodeTransitions.ts:218`) is fenced on the from-set but not on the attempt, despite its JSDoc and the raw-SQL containment record describing an attempt-fenced CAS. `BgRunner` calls `failFromRunning` on any non-superseded throw, so a cancelled run's late rejection can fail the retried attempt.
- `publishOutcome` (`nodeTransitions.ts:395`) fences only when the caller passes `attemptId`; `NodeDefinition.applyOutcome` passes it only when `opts.fenceSuperseded` (`nodes/shared/nodeDefinition.ts:433`), so most terminals are from-set fenced only.
- Known call sites: `pipelineNode.ts:163` (fix loop only checks `status === 'running'`, a successor is also running), `reviewNode.ts:159-165` (MR-state gate), `buildNode.ts:368-394` (`recoverBranch`), `runRows.ts:81-139` (fallback closes all running rows).
- `stageError` (`transitionTable.ts:123`, `running -> failed`) is unfenced, so a superseded plan run can fail the new attempt.

## Required change

1. Add the attempt token to `apply`/`failFromRunning` when the caller has one; check affected rows and map a miss to `RunSupersededError`.
2. Make `applyOutcome` always pass the held attempt token; keep the unfenced form only for explicit reconciler writes.
3. Fix the listed call sites to pass the run's attempt token (`fenceSuperseded: true` where the API is used).
4. Decide whether `stageError` should be a declared transition with an attempt fence; if not, ensure callers never invoke it for a superseded run.
5. Fix `persistRunRows` so its fallback never closes rows belonging to a different attempt.

## Acceptance criteria

- [ ] Every terminal write from node code is attempt-fenced (or explicitly documented as reconciler-only).
- [ ] A superseded run that finishes late cannot change the successor's status, output, or attempt token.
- [ ] A lost fence produces `RunSupersededError` (handled quietly), not a generic failure.

## Tests

- Extend `lib/engine/runtime/transitions/*.test.ts` with supersede races for `apply`/`publishOutcome`.
- Add a regression test for the pipeline fix loop and the plan supersede path.
- `npx vitest run lib/engine/runtime/transitions lib/engine/nodes/kinds/pipeline lib/engine/nodes/kinds/plan`

## Notes

- `docs/coding-patterns.md` and the transition table are the reference for declared from->to pairs; do not add ad-hoc status writes.
