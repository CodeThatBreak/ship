# T07: Reconcile pending nodes

- Priority: P1
- Size: M
- Depends on: T06 (start intent and advance journaling)
- Findings: TR-08, DF-15

## Context

The reconciler (`lib/engine/runtime/reconcile/reconciler.ts`) repairs nodes after crashes using lease expiry and persisted run state. The flow lifecycle authority decides whether a flow can complete: statuses in `QUIESCENCE_BLOCKING_NODE_STATUSES` block completion.

## Problem

- The reconciler's state walk (`reconciler.ts:182`) covers `running, waiting, awaiting_approval, approved, done` but excludes `pending`.
- `pending` is deliberately non-blocking for quiescence (`lib/engine/runtime/flowLifecycle/constants/flowLifecycle.ts:14,26-32`).
- Consequence: a flow whose downstream nodes are `pending` (crash between terminal and advance, or a manual-entry template) is marked `done` with nodes that never ran. It is indistinguishable from a real completion. Recoverable only by a manual RUN.

## Required change

1. Add a reconciler step that starts auto nodes whose join conditions are satisfied but which are still `pending` in an active flow (or re-drive the journaled advance from T06).
2. Make the quiescence rule honest: either `pending` blocks completion while upstream work is still expected, or the flow carries an explicit "intentionally skipped" marker.
3. Keep manual-entry nodes excluded from auto-start.

## Acceptance criteria

- [ ] A flow with a lost advance is re-driven to completion (or fails loudly) without a manual RUN.
- [ ] A flow cannot be marked `done` while a reachable auto node is still `pending`.
- [ ] Manual-entry templates still complete without running their entry node.

## Tests

- Extend `lib/engine/runtime/reconcile/*.test.ts`: kill between terminal and advance, assert recovery.
- Add a lifecycle test for `pending` quiescence semantics.
- `npx vitest run lib/engine/runtime/reconcile lib/engine/runtime/flowLifecycle`

## Notes

- Confirm intended UX before changing quiescence: a flow with a manual entry node is expected to complete immediately (needs confirmation per the audit).
