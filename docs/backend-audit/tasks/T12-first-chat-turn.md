# T12: First chat turn detection across kinds

- Priority: P1
- Size: S
- Depends on: none
- Findings: BUILD-1, BUILD-2, N-03

## Context

`sendChat` claims a node (`chatRefine`: `pending -> running`) before calling the kind's `chat()` handler (`lib/engine/flow/flowChatService.ts:46`). `isFirstTurn(status)` (`lib/engine/nodes/shared/agentRunNode.ts:191-194`) is meant to treat the first message on a never-run node as "the composer is the prompt body".

## Problem

- `chat()` reads the live node row, which `sendChat` has already flipped to `running`; `isFirstTurn` requires `pending|failed`, so it is always false in production.
- `AgentRunNode` has a `claimedStatus` parameter for exactly this, but callers don't pass it (`agentRunNode.ts:340` only in the reply catch).
- Affected overrides: `buildNode.ts:318-323`, `agentTemplateNode.ts:273`, `resolveNode.ts:305`.
- Consequence: the first message runs a "follow-up" with `followUpOn: null`; build with no plan falls into refine and throws instead of answering `BUILD_CHAT_HINT`; resolve treats the first message as `instructions`.
- The build hint path returns without a transition (`buildNode.ts:323-324`), leaving the claimed node `running` until the lease expires.

## Required change

1. Pass `ctx.turnClaim?.previousStatus` (or thread `previousStatus`) into every `isFirstTurn` call in `chat()` overrides.
2. On the hint/decline path, revert the claim through the declared `chatRevert` transition before returning.
3. Audit all `chat()` overrides for the same pattern (`rg "isFirstTurn" lib/engine`).

## Acceptance criteria

- [x] The first chat message on a fresh node runs the configured prompt (not a refine).
- [x] Build with no plan answers the hint and leaves the node in its pre-claim status.
- [x] Unit tests exercise `chat()` through a claimed context, not by calling `turn()` directly.

## Tests

- Update `lib/engine/nodes/kinds/build/chatFirstTurn.test.ts` (currently calls `def.chat()` on a `pending` row, which hides the bug).
- Add the same for agent/resolve.
- `npx vitest run lib/engine/nodes/kinds/build lib/engine/nodes/kinds/agent lib/engine/nodes/kinds/resolve`

## Notes

- The composer-as-prompt behavior is documented; check `docs/engine-overhaul` for the intended contract before changing semantics.
