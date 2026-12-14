# T22: API boundary validation

- Priority: P1
- Size: S-M
- Depends on: none
- Findings: F1, F4, F5, F6, F7, F11

## Context

AGENTS.md §3.4 requires every external input (body, query, params, env) to be validated at the boundary with Zod, and route handlers to parse, call a service, and serialize. `toErrorResponse` maps typed errors to HTTP and hides internals.

## Problem

- `app/api/templates/[id]/preview/route.ts:9` - `assertTemplateExists` is async but used without `await`; the 404 branch is dead code and `evaluate` has no try/catch.
- `app/api/templates/[id]/route.ts:29-44` - PATCH body is `as`-cast to template/node/edge/position shapes with no Zod validation, then passed to the store.
- `app/api/tasks/materialize/route.ts:15-24` - `body?.task as LiveTask` after checking only id/key/type; a partial task is persisted (Prisma drops `undefined`), and provider/DB errors escape as HTML 500.
- `app/api/templates/[id]/validate/route.ts:12-16` - body checked only as "object", then cast; `{ nodes: "x" }` throws inside `lintDraft` -> 500.
- `app/api/templates/route.ts:22-25` - `safeParse(raw ?? {})` falls back to `{}`; an invalid body silently creates a default-named template instead of 400.
- Several GET handlers have no `toErrorResponse` (e.g. `flows/[id]/route.ts:8-13`, `flows/[id]/chat/route.ts:18-23`, `node-templates/route.ts:11-15`, `settings/route.ts:15-17`, `contracts/route.ts:7-29`), so errors become non-JSON 500s.

## Required change

1. Await the preview existence check and wrap `evaluate`.
2. Add Zod schemas for the template PATCH payload, the materialize task (provider schema), and the validate body; return 400 on failure.
3. Do not fall back to `{}` on a failed create parse.
4. Wrap the listed GET handlers with `toErrorResponse`.

## Acceptance criteria

- [x] Invalid bodies return 400 with `{error, code}`, never a 500 or a silently created default.
- [x] Previewing a deleted template returns 404.
- [x] Every route in the list returns JSON errors for typed failures.

## Tests

- Add route-level tests where the harness exists; otherwise unit-test the new schemas.
- `npm run typecheck && npm run lint`

## Notes

- `contracts/route.ts` also swallows invalid `config` JSON as `null`; fail loudly instead.
