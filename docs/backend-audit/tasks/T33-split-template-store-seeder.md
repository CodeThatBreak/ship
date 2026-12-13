# T33: Split TemplateStore and TemplateSeeder

- Priority: P2
- Size: L
- Depends on: none
- Findings: Q01, Q02 (audit quality findings [01], [02])

## Context

AGENTS.md asks for one responsibility per class and flags files over ~200 lines as a refactor signal. `tests/architecture/engineClassSize.test.ts` freezes the current exceptions.

## Problem

- `lib/engine/templates/templateStore/templateStore.ts:44` - 1247 lines, 45 methods: graph read, template/node/edge CRUD, linting, catalog projection, trigger normalization, slug/key allocation. It imports 20+ collaborators.
- `lib/db/templateSeeder.ts:74` - a single 731-line `seed()` method holding all built-in node templates, starter graphs and edges inline (class-file purity forbids module-level constants, so the data lives inside the method).

## Required change

1. Split `TemplateStore` by responsibility: graph reader, writer, lint service, catalog projector, node-template store. Keep the pinned `templateStore` import surface as a thin facade.
2. Move seed data into named data modules (e.g. `lib/db/seeds/*.ts`) and keep `TemplateSeeder` as a thin orchestrator.
3. Shrink the allowlist in `tests/architecture/engineClassSize.test.ts`.

## Acceptance criteria

- [x] No backend class exceeds the size threshold except documented exceptions. (T33: `TemplateStore` facade is 217 code lines; all collaborators ≤307; `engineClassSize` frozen list is now empty and `templateSeeder.ts` left the class-file-purity frozen offenders.)
- [x] Behavior is unchanged: existing template and seed tests pass. (Full suite 2753 tests pass; typecheck/lint/build pass.)
- [x] The seeder still produces an identical database. (`lib/db/templateSeeder.test.ts` pins the seeded ids/keys/kinds/counts on the test DB and re-seed idempotency.)

## Tests

- `npx vitest run lib/engine/templates lib/db`
- Seed a scratch DB before/after and diff the result.

## Notes

- Do this last: it touches many imports and will conflict with other tasks. Prefer a quiet branch.
