# T25: Identity constraints and flow deletion

- Priority: P1
- Size: M
- Depends on: none
- Findings: DF-05, DF-06, DF-07

## Context

Several rows are treated as identities without a unique constraint, and flow deletion must remove every child row or the delete is either blocked or leaves work running against a dead flow.

## Problem

- **run_ref** (`prisma/schema.prisma:421`): only a non-unique index, yet `persistRunRows` (`lib/engine/nodes/shared/nodeSupport/utils/runRows.ts:84-110`) does updateMany -> findFirst -> updateMany outside a transaction, and `leaseRows.ts:26-31` updates **by** runRef. On re-attach an old row can hold the same runRef, so two `running` rows survive and the lease is stamped on both.
- **hooks** (`schema.prisma:575-589`): no unique `(flowId, nodeKey)` or `(templateId)`. `hookStore.syncTemplate` and `ensureForNode` (`hookStore.ts:68-94,102-118`) are read-then-create (and the read runs outside the caller's transaction), so concurrent saves create duplicate hooks; `findFirst` then picks one arbitrarily and the other endpoint stays live.
- **flow deletion** (`lib/engine/runtime/flowFactory/utils/flowChildDeletes.ts:12-23`): does not delete `jobs` (no FK, nothing blocks) or legacy `hook_deliveries`. Leftover jobs keep running against a deleted flow; on terminal failure `emitJobFailed` inserts an event into the deleted flow -> FK violation aborts the sweep. `hook_deliveries` rows reference hooks with `ON DELETE RESTRICT`, so the delete transaction rolls back and the flow becomes undeletable.

## Required change

1. Make `runs.run_ref` unique (or key everything by run row id) and wrap the upgrade sequence in one transaction; never close rows of a different attempt.
2. Add partial unique indexes for hooks (`UNIQUE (flow_id, node_key) WHERE flow_id IS NOT NULL`, `UNIQUE (template_id) WHERE template_id IS NOT NULL`) and use `upsert`/`ON CONFLICT`.
3. Delete `jobs` by flowId (and `hook_deliveries` by hook id) in the delete transaction.

## Acceptance criteria

- [ ] Two concurrent runs can never share a runRef; one run row per run.
- [ ] Concurrent hook syncs produce exactly one hook per node/template.
- [ ] Deleting a flow with jobs and legacy deliveries succeeds and leaves no orphan work.

## Tests

- Extend runRows/hookStore tests with concurrent writers (test DB).
- Add a flow-delete test with a queued job.
- `npm run db:test:setup && npx vitest run lib/engine/runtime lib/engine/templates`

## Notes

- The hook_deliveries part is *needs confirmation*: verify whether any deployed DB still has rows in that table before adding the deletion.
