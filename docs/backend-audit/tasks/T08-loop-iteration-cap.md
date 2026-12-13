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

- [ ] A self-loop with an always-true condition stops at the cap with a typed terminal/held state.
- [ ] The counter survives restart.
- [ ] The cap is configurable and defaults to a safe value.

## Tests

- Extend `lib/engine/flowEngineLoopReset.test.ts` (or add `loopCap.test.ts`) with an always-true loop.
- `npx vitest run lib/engine/flowEngineLoopReset.test.ts lib/engine/runtime/staging`

## Notes

- Check `docs/flow-templates/sdlc-loop.yaml` for the intended loop shape before choosing defaults.
