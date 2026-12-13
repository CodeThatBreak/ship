# T24: Hot query indexes and job retention

- Priority: P1
- Size: S
- Depends on: none
- Findings: DF-04, DF-08, DF-18

## Context

The worker polls every 30 s (poller, reconciler, waits, jobs). Several hot queries run on tables that grow forever.

## Problem

- **jobs**: no `@@index([flowId])`, no `(status, leaseUntil)` index, and no retention sweep. Every tick runs `hasLiveMrCreateJob` per MR node, a quiescence `NOT EXISTS (... jobs ...)` per candidate flow, and the heal pass - each a sequential scan on an ever-growing table.
- **nodes**: the due-wait sweep (`lib/engine/runtime/waits/waitStore.ts:268-276`) filters `status='waiting' AND wait_until <= now()` with no supporting index and **no LIMIT**; it fires results one by one and runs every tick plus per flow. A backlog can make one tick exceed 30 s.
- **flows**: `flowReadModel.list()` loads every flow (including JSONB) ordered by `updatedAt` with no index and no pagination; `messageStore.listMessages` has no `take`.

## Required change

1. Add a Prisma migration with `@@index([flowId])` and `@@index([status, leaseUntil])` on jobs.
2. Add a retention job deleting terminal jobs older than N days.
3. Add a partial index `nodes(status, wait_until) WHERE status = 'waiting'` and a bounded batch (`LIMIT` + `FOR UPDATE SKIP LOCKED`) to the wait sweep.
4. Add `flows(updatedAt)` index; paginate `flowReadModel.list()`; add `take` to `listMessages`.

## Acceptance criteria

- [ ] `EXPLAIN` shows index scans for the three hot queries.
- [ ] A large waiting backlog is processed in bounded batches.
- [ ] Terminal jobs are pruned on a schedule.
- [ ] Flow/message lists are bounded.

## Tests

- Migration applies cleanly on the test DB.
- Extend waitStore tests with a batch-limit case.
- `npm run db:test:setup && npx vitest run lib/engine/runtime/waits lib/engine/runtime/jobs`

## Notes

- Keep the raw SQL containment list accurate if the sweep uses raw SQL.
