# T06: Durable edge advance and flow start intent

- Priority: P1
- Size: M
- Depends on: T05 (fencing first, so retries cannot double-apply)
- Findings: PLAN-4, N-06, TR-04, TR-16, START-13

## Context

A node terminal is committed in one transaction, but advancing the graph (`StageRunner.advanceFrom` / `postTerminal`) happens after it. Several callers do that follow-on work in a background promise with no journal, so a crash or transient error between the terminal and the advance strands the flow with no retry.

## Problem

- `lib/engine/nodes/kinds/plan/planFinalizer.ts:32-42` approves the plan, then `host.bg(advanceFrom)`. `BgRunner`'s catch only emits an error event and calls `failFromRunning`, which no-ops on an `awaiting_approval`/`done` node. One transient failure strands the chain permanently.
- `lib/engine/nodes/chains/sdlcChain.ts:88-89,132-142`: when MR creation is requeued, the later sweep success never resumes the edge walk; the sweep handler only calls `mrCreates.handle(job)` (`flowPoller.ts:79`) and `JobQueue.sweepDue` then completes the job.
- `lib/engine/flow/flowRetryService.ts:118`: the plan-retry replay runs the turn in the background but never dispatches `postTerminal` (unlike `sendChat` and the normal retry path).
- `lib/engine/runtime/flowFactory.ts:136-145` + `lib/engine/flowEngine/flowEngine.ts:418`: `void host.start(id)`; if `start()` rejects (missing graph, DB error) the entry nodes stay `pending` forever. The reconciler never handles `pending` (see T07).

## Required change

1. Journal the advance intent durably (a `jobs` row or a flow column) before/with the terminal, and have the worker re-drive it idempotently; or make the advance part of the same transaction as the terminal where possible.
2. On `mr_create` sweep success, resume the chain's edge advance (or make the chain observe job completion).
3. Dispatch `postTerminal` after the plan-retry replay when a new success terminal landed (mirror `flowChatService.ts:71-73`).
4. Persist the start intent (job or column) so a crashed start is re-driven; contain `start()` errors instead of leaving a `void` rejection.

## Acceptance criteria

- [ ] A crash immediately after a plan approval does not strand the chain: the advance is retried.
- [ ] A requeued MR-create job that later succeeds starts the downstream gate/review.
- [ ] A plan retry that lands a success terminal finalizes the artifact and advances.
- [ ] A failed flow start is retried or surfaced, never silently leaves entry nodes pending.

## Tests

- Fault-injection test: make `advanceFrom` throw once, assert a retry advances.
- Extend `flowEngineHostWebhook.test.ts`/`flowEngine.test.ts` for the start-retry path.
- `npx vitest run lib/engine/flow lib/engine/runtime/flowFactory lib/engine/nodes/chains`

## Notes

- The reconciler is the natural recovery driver; reuse it rather than adding a second retry loop.
