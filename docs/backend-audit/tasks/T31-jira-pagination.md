# T31: Jira pagination and typed errors

- Priority: P2
- Size: S
- Depends on: none
- Findings: R11, R12

## Context

The Jira task provider fetches issues for the live task feed; the Jira integration service talks to the instance API.

## Problem

- **Truncated search** (`lib/engine/tasks/providers/jira.ts:316-343`): the search hard-codes `maxResults=50` with no pagination and no truncation signal; `expandParents` inherits the cap. Users with >50 matching issues silently see a truncated table. There is no 429/`Retry-After` handling (unlike the GitLab client).
- **Untyped not-found** (`lib/integrations/jira/service.ts:86`, `lib/engine/tasks/providers/jira.ts:134,167`): a missing Jira instance throws a plain `Error('jira instance not found')`, while the GitLab equivalent throws `NotFoundError`. `toErrorResponse` maps only `DomainError`, so the API returns 500 instead of 404.

## Required change

1. Paginate (`startAt`/`nextPageToken`) or return an explicit `truncated` flag; retry 429/5xx with backoff.
2. Throw `NotFoundError('task instance', id)` at the provider boundary.

## Acceptance criteria

- [x] More than 50 matching issues are either all fetched or visibly marked truncated.
- [x] A rate-limited Jira is retried with backoff.
- [x] A deleted instance id returns 404, not 500.

## Tests

- Unit-test pagination with a fake fetch returning two pages.
- `npx vitest run lib/engine/tasks lib/integrations`
