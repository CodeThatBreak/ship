# T38: Add missing store and service tests

- Priority: P2
- Size: M
- Depends on: none
- Findings: Q17 (audit quality finding [17])

## Context

AGENTS.md's Definition of Done requires tests for new service classes and row mappers. The test database harness exists (`tests/helpers/testDatabase`).

## Problem

Untested service classes include:

- `lib/db/stores/eventStore.ts` (`EventStore`)
- `lib/db/stores/settingsStore.ts` (`SettingsStore`)
- `lib/db/stores/messageStore.ts` (`MessageStore`)
- `lib/db/stores/repoStore.ts` (`RepoStore`)
- `lib/comments/commentService.ts` (`CommentService`)
- `lib/engine/tasks/taskService/taskService.ts` (`TaskService`)
- `lib/engine/tasks/liveTaskFeed/liveTaskFeed.ts` (`LiveTaskFeed`)
- `lib/engine/runtime/commentStore` (`CommentIngestor`)
- `lib/engine/nodes/kinds/resolve/resolveFinisher.ts` (`ResolveFinisher`)

Their row-decoding and error paths are unverified; regressions surface only in integration tests.

## Required change

1. Add one test file per store/service, covering: happy path, malformed persisted JSON (must fail loudly or log per the intended policy), and an empty result.
2. Use the existing test database harness where a DB is needed.

## Acceptance criteria

- [ ] Every listed class has a test file.
- [ ] Each test covers a corrupt-row case.
- [ ] `npm test` passes.

## Tests

- `npm run db:test:setup && npx vitest run lib/db lib/comments lib/engine/tasks lib/engine/runtime/commentStore`

## Notes

- Coordinate with T23 (commentService gets a Zod row mapper there) and T10/T17 (resolve/review state).
