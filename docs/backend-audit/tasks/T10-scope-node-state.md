# T10: Scope durable node state by node id

- Priority: P1
- Size: M
- Depends on: none
- Findings: V8, PLAN-5, N-09, BUILD-9

## Context

Nodes persist durable state as artifacts (plan versions, verify progress, gate progress, resolve ledger, review posting ledger). `nodeSupport.latestArtifact(flowId, kind, { nodeType })` (`lib/engine/nodes/shared/nodeSupport.ts:326-341`) orders by version across all artifacts of that type in the flow.

## Problem

Artifact lookups are scoped by `nodeType` (the template id / `pipeline` / `review` / `plan`), not by node id:

- `lib/engine/nodes/kinds/plan/planStore.ts:27-28` - `latestArtifact(flowId, 'plan')` has no node filter; `planFinalizer.ts:35-36` can approve another plan node's artifact.
- `lib/engine/nodes/kinds/verify/verifyProgressStore.ts:27-33` - deadline and fix budget can come from a sibling verify node.
- `lib/engine/nodes/kinds/pipeline/gateProgressStore.ts:28-44` - same for gate deadline/fix budget.
- `lib/engine/nodes/kinds/resolve/resolveFinisher.ts:428` - recovery can replay another resolve instance's ledger/pushState.
- `lib/engine/nodes/kinds/review/reviewNode.ts:278` - posted-hash ledger can be shared between review instances.
- `lib/engine/nodes/kinds/build/buildNode.ts:344-355` - preview reads an unscoped plan while the run scopes it (parity bug).

A template may contain the same node twice (see `flowEngineChatAndManual.test.ts:190-192`, two nodes sharing one `nodeTemplateId`).

## Required change

1. Include the node id in every durable-state artifact read/write (artifact `nodeId` or a dedicated meta field).
2. Migrate reads: ignore artifacts that don't belong to the current node (keep old artifacts readable for history).
3. Make the build preview use the same scoped plan read as the run path.
4. Add an invariant test: two instances of the same kind never see each other's progress/ledger.

## Acceptance criteria

- [x] Two plan (verify/pipeline/resolve/review) nodes in one flow cannot read or overwrite each other's progress, deadline, budget, or ledger.
- [x] Recovery of one instance never replays another's ledger.
- [x] Existing single-instance flows behave unchanged.

> Verified: two-instance fixtures for plan (`planStore.test.ts`) and verify (`verifyProgressStore.test.ts`, new), plus a real-DB two-instance filter test in `nodeSupport.test.ts`; pipeline/resolve/review reads are scoped in code to the owning node id and covered by the DB filter invariant + their existing suites (no dedicated per-kind two-instance fixture for those three). Build preview now uses the run path's `{ nodeType: PLAN }` read. Note: writes were already instance-owned (`artifacts.node_id` NOT NULL, `saveArtifact` takes the node id) — scoping is read-side only, no schema change, and legacy rows already carry their owner.

## Tests

- Add a two-instance fixture test per store (at least plan + verify).
- `npx vitest run lib/engine/nodes/kinds/plan lib/engine/nodes/kinds/verify lib/engine/nodes/kinds/pipeline lib/engine/nodes/kinds/resolve lib/engine/nodes/kinds/review`

## Notes

- Check version ordering: versions are per `(nodeId, kind)`, so filtering by node id is sufficient once the query includes it.
