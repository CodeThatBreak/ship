# T26: Transaction boundaries, timeouts and pool safety

- Priority: P1
- Size: M
- Depends on: T25 (some of the same call sites)
- Findings: DF-02, DF-09, DF-13, R21

## Context

`Database.transaction` (`lib/db/database.ts:76-79`) wraps Prisma interactive transactions. The pg pool from `@prisma/adapter-pg` defaults to 10 connections. Prisma 7 defaults are `maxWait 2000 ms`, `timeout 5000 ms`.

## Problem

- **Pool queries inside transactions** (DF-02): `flowFactory.create` opens a tx and `insertSnapshots` -> `appLayerConfig` -> `getDb().getSetting(...)` on the pool; `hookStore.ensureForNode(tx)` and `syncTemplate(tx)` read hooks without passing `tx` (`hookStore.ts:104`, `nodeConfig.ts:76-79`, `nodeStore.ts:79`). With 10 concurrent transactions each holding a connection and waiting for an 11th, everything stalls until `maxWait`/`timeout` aborts.
- **Multi-row write without a transaction** (DF-09): `planStepStore.syncFromPlan` (`planStepStore.ts:35-105`) loops update/create/delete + aggregate outside a tx; a crash leaves the checklist half-merged. `replace` in the same file already uses a tx.
- **Transaction time limits** (DF-13): flow creation, template saves and flow deletion can exceed the 5 s default on a loaded/remote DB, aborting with P2028.
- **No DB timeouts** (R21): `lib/db/prismaClient.ts:26-31` configures no statement/connection timeout; a lock or saturated pool can hang a request or worker indefinitely.

## Required change

1. Thread `tx` into every read performed inside a transaction (`appLayerConfig`, hook lookups, settings).
2. Wrap `planStepStore.syncFromPlan` in `db.transaction`.
3. Pass explicit `timeout`/`maxWait` for known-large transactions (flow create/delete, template save).
4. Configure a `statement_timeout`/query timeout and a pool `connectionTimeoutMillis`.

## Acceptance criteria

- [x] No pool query is issued on the global client inside an interactive transaction (grep + review).
- [x] `syncFromPlan` is atomic.
- [x] Large transactions have explicit budgets.
- [x] A stuck DB call fails after a bounded time instead of hanging.

## Tests

- Add a `syncFromPlan` rollback test.
- Concurrency test with N parallel flow creations against the test DB (N >= pool size).
- `npm run db:test:setup && npx vitest run lib/engine/runtime lib/db`

## Notes

- Prefer passing the transaction client explicitly over ambient context; keep the containment rules for raw SQL intact.
