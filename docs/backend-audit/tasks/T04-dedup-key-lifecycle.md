# T04: Dedup key lifecycle

- Priority: P0
- Size: S
- Depends on: none
- Findings: TR-10, DEDUP-08, DF-03, N-08

## Context

`JobQueue.enqueue` deduplicates on `dedup_key` (e.g. `mr_create:<flow>:<_>`, cancel keys per node). A deduplicated enqueue makes callers believe a live intent already owns the work. `JobQueue.complete` marks a job done but leaves `dedup_key` set, so the key lives as long as the row.

## Problem

- `lib/engine/runtime/jobs/cancelHandler.ts:53-54` returns early when the node already left the cancelable set - before `clearDedupKey`.
- `lib/engine/flow/flowCancelService.ts:38-46` treats the resulting deduplicated enqueue as "a live intent owns the finalize" and silently does nothing. Every later cancel for that node is a no-op.
- `lib/engine/runtime/jobs/mrCreateHandler.ts:92-94` completes the job and clears the key in two separate statements; a crash between them leaves a `done` job holding `mr_create:...` forever (`reviveForRetry` only looks at queued rows).
- `lib/engine/flow/flowFinishService.ts:121-124` already works around this by clearing the key after a no-op cancel - evidence the bug is known.

## Required change

1. Free the dedup key on every terminal path, including handler early returns. Prefer clearing it inside `JobQueue.complete` (single statement/transaction) so no caller can forget.
2. Run complete + clear in one transaction where the key must persist until completion (MR create).
3. Remove the `flowFinishService` workaround once `complete` owns the behavior.

## Acceptance criteria

- [ ] A no-op cancel (node already terminal/approved) frees its key; a later cancel enqueues and runs.
- [ ] A crash between job completion and key clearing cannot permanently disable MR creation for a flow.
- [ ] No caller still needs a manual `clearDedupKey`.

## Tests

- Extend `lib/engine/runtime/jobs/jobQueue.test.ts` (complete frees key) and the cancel service tests: cancel after a no-op cancel works.
- `npx vitest run lib/engine/runtime/jobs lib/engine/flow`

## Notes

- Check every `dedup_key` writer: `rg "dedupKey|dedup_key" lib app`.
- Do not weaken dedup for genuinely live intents: only free the key once the job is terminal.
