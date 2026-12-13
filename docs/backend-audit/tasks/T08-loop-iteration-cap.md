# T08: Loop iteration cap

- Priority: P1
- Size: S-M
- Depends on: none
- Findings: TR-07

## Context

Loop edges re-enter a cycle: `LoopJoin.enter` (`lib/engine/runtime/staging/loopJoin.ts:33`) resets nodes via `loopReentry`, and `StageRunner.advanceFrom` (`lib/engine/runtime/staging/stageRunner.ts:82-97`) starts the target again through `postTerminal -> advanceFrom`.

## Problem

- There is no iteration counter or limit anywhere (`rg "maxLoops|iterationLimit"` finds nothing). A loop edge whose `when` stays truthy re-runs its cycle indefinitely: unbounded agent runs and spend, and the flow never reaches a terminal.
- The recursive promise chain also grows each cycle.

## Required change

1. Persist a per-loop-edge (or per-cycle) iteration count - a graph fact or flow variable, not in-memory state.
2. Enforce a configurable cap (template-level default, per-edge override if the schema supports it).
3. On exceeding the cap, transition deterministically: hold for approval or fail the loop with a typed event - never silently continue.
4. Expose the count in the flow read model for observability.

## Acceptance criteria

- [x] A self-loop with an always-true condition stops at the cap with a typed terminal/held state.
- [x] The counter survives restart.
- [x] The cap is configurable and defaults to a safe value.

## Implementation note (lane-d/T08)

- Counter home: `loop_iterations` artifact meta on the loop target node (the
  VerifyProgressStore/GateProgressStore bounded-budget precedent) — durable,
  Zod-validated, no schema change. Owned by `LoopIterationStore`
  (`lib/engine/runtime/staging/loopIterationStore.ts`); spend-before-re-enter,
  `exceeded` latch makes re-drives idempotent.
- Cap: `LOOP_LIMITS.MAX_ITERATIONS = 10` (`constants/loopCap.ts`); per-edge
  `maxIterations` override on `TemplateEdgeSpec`, honored from the flow's
  template-graph snapshot. Limitation: `flow_template_edges` has no column
  for it, so editor/YAML-saved templates fall back to the default until a
  schema column lands — flagged, not silently dropped (see the field doc).
- Exceed behavior: FAIL deterministically (chosen over hold-for-approval —
  approving would re-walk the same edge and re-hold forever). The source node
  takes the declared `loopCapExceeded` transition (done/approved → failed)
  beside a typed `loop_cap_exceeded` event; the walk breaks. Retry does NOT
  reset the counter (would reopen the unbounded loop); the latch re-fails
  loudly on the next advance.
- Read model: `FlowData.loopIterations` projects the ledger (from/to/
  nodeKey/iteration/cap/exceeded).
- Tests: `lib/engine/flowEngineLoopCap.test.ts` (always-true 2-node cycle —
  graph lint rejects literal self-edges; configurable cap stops at 2;
  fresh-engine reconstruction respects the latch; default cap 10).

## Tests

- Extend `lib/engine/flowEngineLoopReset.test.ts` (or add `loopCap.test.ts`) with an always-true loop.
- `npx vitest run lib/engine/flowEngineLoopReset.test.ts lib/engine/runtime/staging`

## Notes

- Check `docs/flow-templates/sdlc-loop.yaml` for the intended loop shape before choosing defaults.
