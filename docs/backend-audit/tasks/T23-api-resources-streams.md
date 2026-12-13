# T23: API resources, streams and ordering

- Priority: P1
- Size: M
- Depends on: none
- Findings: F2, F3, F8, F9, F10, F12

## Context

Route handlers own request-scoped resources (streams, stores, hooks). Services own business logic. `lib/composition` is the sanctioned composition root.

## Problem

- **Stream lifecycle** (`app/api/repos/test-setup/route.ts:37-66`): an NDJSON stream runs the probe in a `void (async () => ...)()` IIFE; on client disconnect the controller is no longer readable and the unguarded `controller.close()` in `finally` throws an unhandled rejection. No `cancel()` handler or abort signal exists, so the real worktree setup keeps running after the client is gone.
- **Broken composition root** (`lib/composition/container.ts:46-59`): returns store **classes**, not instances (`stores: { events: EventStore, ... }`), though every store needs `constructor(db: Database)`. `createContainer` is never called, and `prisma` is unused.
- **Unvalidated persisted JSON** (`lib/comments/commentService.ts:36-54`): `JSON.parse(c.raw) as Partial<HostComment>`, swallowed to `{}` on failure, then `??` back-fill - the fallback pattern the repo bans for persisted payloads.
- **Hook removed before delete** (`lib/engine/templates/templateStore/templateStore.ts:547`): `hookStore.removeTemplate(templateId)` runs before the delete transaction; if the transaction fails the template survives with its webhook silently broken.
- **Webhook journal bypass** (`app/api/webhooks/gitlab/route.ts:43-47,76-85`): deliveries without `X-Gitlab-Event-UUID` go through `dispatchDirect` with no dedup and no catch; a throw returns 500, GitLab retries, the event is ingested again.
- **Process-bound state** (`app/api/health/route.ts:15`): module-level `firstSeenHeld` resets per instance/HMR and reports a different `since` per process.

## Required change

1. Guard `controller.close()`, add `cancel()` with an `AbortController`, and abort the probe on disconnect.
2. Construct store instances in `createContainer` (or delete the dead root).
3. Parse `comment.raw` with a Zod schema via the row-mapper helper; fail loudly on corruption.
4. Move the hook removal inside the delete transaction.
5. Journal non-UUID webhook deliveries too (synthetic dedup key) or catch and return 200 like the UUID path.
6. Move `firstSeenHeld` into the process-services container or drop the diagnostic.

## Acceptance criteria

- [ ] Client disconnect does not produce an unhandled rejection and stops the probe.
- [ ] Corrupt comment JSON is reported, not silently rendered.
- [ ] A failed template delete cannot break its webhook.
- [ ] A redelivered GitLab event without a UUID is not processed twice.

## Tests

- Add a commentService row-mapper test (currently untested).
- Add a template delete failure test if the harness allows.

## Notes

- `container.ts` may simply be dead code; confirm intent before rewriting it.
