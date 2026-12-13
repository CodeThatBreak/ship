# T35: Extract the job dispatch envelope

- Priority: P2
- Size: M
- Depends on: T03 (lease lifecycle), T04 (dedup keys)
- Findings: Q04, Q05 (audit quality findings [04], [05])

## Context

Dispatching an inline job means: enqueue with a dedup key -> claim -> run the handler -> complete or fail with backoff. This envelope is copy-pasted in at least six places.

## Problem

- Copies: `app/api/hooks/[id]/route.ts:82-111`, `app/api/webhooks/gitlab/route.ts:50-65`, `lib/engine/flow/flowCancelService.ts:37-48`, `lib/engine/flow/flowFinishService.ts:109-125`, `lib/engine/nodes/chains/sdlcChain.ts:115-140`, `lib/engine/runtime/effects/verbs/createChangeRequest.ts:76-117`.
- Two API routes therefore carry 85-120 lines of orchestration instead of parse/call/serialize.
- `FlowFinishService.cancelHeldNode` (`flowFinishService.ts:102-125`) is a copy of `FlowCancelService.cancel` with a divergent `clearDedupKey` workaround.

## Required change

1. Add `JobQueue.dispatchInline({ kind, dedupKey, payload, handler })` returning a typed delivery verdict (dispatched / deduplicated / failed).
2. Migrate all six call sites; delete the copies.
3. Extract one `CancelHandler.journalAndRun(flowId, nodeKey, opts)` used by cancel and finish.

## Acceptance criteria

- [ ] One implementation of the envelope.
- [ ] No route contains job orchestration beyond calling the service.
- [ ] Behavior is identical (same dedup, retry and terminal semantics).

## Tests

- Existing job/flow/route tests must pass unchanged.
- `npx vitest run lib/engine/runtime/jobs lib/engine/flow`

## Notes

- Depends on T03/T04 so the envelope is extracted after its semantics are fixed, not before.
