# T09: Finish a flow that holds an approved node

- Priority: P1
- Size: S
- Depends on: none
- Findings: TR-09

## Context

`FlowFinishService.finish` (`lib/engine/flow/flowFinishService.ts:76`) is the manual escape hatch. It cancels held nodes and stamps the flow terminal. The reconciler's heal pass (`reconciler.ts:154-172`) re-opens terminal flows that still hold blocking nodes.

## Problem

- `FINISH_HELD_NODE_STATUSES` includes `approved`, but `CancelHandler.handle` returns early for `approved` (`lib/engine/runtime/jobs/cancelHandler.ts:54`).
- The verdict still stamps the flow `done`, and the heal pass immediately re-opens it because `approved` is in `QUIESCENCE_BLOCKING_NODE_STATUSES`.
- Result: Finish returns 200 but the flow is active again within one tick - the escape hatch fails exactly where it is needed.

## Required change

Pick one, documented behavior:
1. Refuse Finish (409) while an `approved` node exists, telling the user to complete/decline it; or
2. Give `approved` a declared forced terminal (e.g. `approved -> done` with a `finished` reason) applied by the finish job; or
3. Exempt the just-finished flow from the heal pass.

Option 2 is preferred: it makes Finish do what it claims.

## Acceptance criteria

- [x] Finish on a flow holding an `approved` node leaves the flow terminal (no re-open on the next reconcile).
- [x] The node status is consistent with the flow verdict.
- [x] The behavior is documented in the service/API error message.

## Tests

- Extend `lib/engine/flow/flowFinishService` tests (or add one) with an approved plan node.
- `npx vitest run lib/engine/flow lib/engine/runtime/reconcile`

## Notes

- Coordinate with the transition table: any new `approved -> done` pair must be declared, not written raw.
