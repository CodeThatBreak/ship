# T36: Unify status and event vocabularies

- Priority: P2
- Size: M
- Depends on: none
- Findings: Q06, Q07, Q08, Q09 (audit quality findings [06]-[09])

## Context

Status values are domain constants (AGENTS.md 2.7) and PG enums are sticky. Today the same sets exist in four places with different coverage, and raw literals are still compared in hot code.

## Problem

- Duplicated sets: `constants/flow.ts:13` (`FLOW_STATUS`), `lib/db/constants/rowStatuses.ts:10-38` (`FLOW_STATUSES`, `NODE_STATUSES`, `RUN_STATUSES`, `ARTIFACT_STATUSES`, `COMMENT_STATUSES`), `lib/engine/constants/vocabulary.ts:55-59,95-110` (`RUN_STATUS`, `ARTIFACT_STATUS`, `COMMENT_STATUS`), `lib/engine/constants/nodeStatus.ts:9` (`NODE_STATUS`). `COMMENT_STATUS` omits `resolving`/`wontfix` that `COMMENT_STATUSES` declares.
- Raw node-status literals: `reconciler.ts:194-212`, `flowManualRunService.ts:119`, `mergeRequestService.ts:31`.
- Raw event kinds: `recoveryDriver.ts:213-217` (`'status'`, `'assistant'`, `'thinking'`, `'tool'`), `reconciler.ts:149/170/216`, `flowPoller.ts:224`; `'thinking'` is missing from `EVENT_KIND`, and `groupEvents.ts:70` duplicates the union.
- Pipeline statuses are raw literals in `gateWaitLoop.ts:176,191,232,255`, while `PIPELINE_STATUS` (`vocabulary.ts:61`) contains only `CANCELED` and is referenced nowhere.

## Required change

1. Make the PG enums mirror one source of truth (`rowStatuses.ts`), and derive the engine/UI sets from it.
2. Replace every raw literal with the constant.
3. Add `THINKING` to `EVENT_KIND` and derive the feed union from it.
4. Declare the full `PIPELINE_STATUS` set and use it across gateWaitLoop/flowPoller/commentIngestor/gitHost.
5. Add a `restricted-syntax` lint rule for status literals in `lib/engine`.

## Acceptance criteria

- [ ] One declaration per status family.
- [ ] No raw status/event literal in the files listed.
- [ ] The lint rule catches a new literal.

## Tests

- `npm run typecheck && npm run lint && npm test`
- Add a vocabulary coverage test asserting every PG enum value exists in the TS constant and vice versa.

## Notes

- Enum values are sticky; do not rename existing PG values.
