# T13: Plan node integrity

- Priority: P1
- Size: M
- Depends on: T05 (attempt fencing), T10 (node-scoped artifacts)
- Findings: PLAN-1, PLAN-2, PLAN-3, PLAN-6, PLAN-7, PLAN-8

## Context

`PlanNode` (`lib/engine/nodes/kinds/plan/planNode.ts`) runs one agent turn, validates the `PlanTurnOutput` envelope, persists the plan artifact + checklist, then publishes a terminal. Chat turns share the same path. Bad output is already handled well (typed errors -> bounded retry -> revert + refusal).

## Problem

- **Superseded escape** (`planNode.ts:270-284`, also `326-341`): `runner.executeRun(...)` sits outside `runPlanTurn`'s try/catch and throws `RunSupersededError` when the attempt moved on; the catch's `revertChat` can also throw it. `StageRunner` then calls `setNodeStatus(..., 'stageError')` - a `running -> failed` transition with no attempt fence - failing the *new* attempt.
- **Artifact before terminal** (`planContract.ts:223-239`, `planStore.ts:59-85`, `planNode.ts:302-307`): the plan version and checklist sync are persisted, then `applyOutcome` runs separately. A crash/supersede between them leaves a published version with no terminal; a retry publishes another version, and a superseded attempt can write a higher version after the winner and become "latest".
- **Reply dropped** (`planNode.ts:150-169`, `327-341`, `413-424`): on the auto-start path a reply-only/`agent_reported`/refusal turn reverts the node but never persists the reply to chat; the returned status is cast from the live row and can be `pending`, outside `NODE_RUN_STATUS`.
- **Reply required** (`schema.ts:78-82` vs `constants/refine.ts:53-54`): `PlanTurnOutput.reply` is `min(1)` though `PLAN_UPDATED_REPLY` exists for "plan but no reply"; a valid plan without a reply burns the retry budget.
- **Agent mirror** (`planNode.ts:248-252`): `followUpOn` prefers the node-row `agentId` mirror over `lastAgentId`, contradicting the inline comment; after a crash the follow-up resumes an older session.
- **Revert guard mismatch** (`planRetryRevert.ts:9-12,19-28` vs `transitionTable.ts:163-182`): `isRevertCandidate` accepts statuses the revert table does not declare, so a recorded `previousStatus` can turn a retry into a hard error.

## Required change

1. Catch `RunSupersededError` around `executeRun` and the reverts; return quietly (like `AgentRunNode`/`BgRunner`).
2. Fence the artifact write on the attempt and make `latestPlan` ignore superseded artifacts; ideally persist the artifact in the terminal batch.
3. Persist the assistant reply before reverting on reply-only paths; hold at `waiting` where the flow must wait for an answer. Narrow the status instead of casting.
4. Preprocess a missing `reply` to `PLAN_UPDATED_REPLY` when a plan is present (or delete the stale constant and docs).
5. Use `lastAgentId(node.id)` (or the run row session id) only.
6. Validate revert candidates against the declared transition row (`isDeclaredPair`).

## Acceptance criteria

- [x] A cancel+retry during a plan run cannot fail the retried attempt.
- [ ] No plan version can be published without a matching terminal, and a superseded attempt can never become "latest". — PARTIAL (T13 implementation): the write is attempt-fenced + attempt-stamped and `latestPlan` only returns terminal-matched versions, so a superseded attempt can never become "latest"; a crash between the artifact write and `applyOutcome` can still leave an orphaned (latest-invisible) artifact row, because persisting the artifact inside the terminal batch is blocked by the outcome API (the output blob must name the artifact id/version minted inside that batch). See `PlanStore.persistPlan`.
- [x] A question/refusal reply is visible in chat and the node waits for an answer.
- [x] `{ plan }` without `reply` is accepted (or the constant is removed).
- [x] Follow-ups resume the latest agent session.

## Tests

- Add a superseded-run test and a reply-only test to `planNode.test.ts`.
- Add a two-attempt artifact-ordering test to `planStore.test.ts`.
- `npx vitest run lib/engine/nodes/kinds/plan`

## Notes

- The §3b apply guard (moved-claim mutation) already refuses mid-run changes; keep reverts on declared `chatRevert` rows.
