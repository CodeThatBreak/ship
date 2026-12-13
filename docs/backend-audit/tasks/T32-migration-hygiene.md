# T32: Migration hygiene

- Priority: P2
- Size: S-M
- Depends on: none
- Findings: DF-11, DF-12

## Context

Prisma migrations live in `prisma/migrations/` and are applied with `prisma migrate deploy`. A failed migration is marked failed and must be repaired manually - it is never rolled back automatically.

## Problem

- **Destructive, no backfill** (`prisma/migrations/20261115152001_template_graph_map/migration.sql:1-9`): drops `flows."templateGraph"` and adds an empty `template_graph`. The migration header itself warns all data is lost. `templateStore.graphForFlow` (`templateStore.ts:85-103`) then silently falls back to the live template for those flows, so in-flight flows can change graph semantics.
- **Partial transaction** (`prisma/migrations/20261123000000_remove_child_flows/migration.sql:8-49`): mixes autocommitted `DELETE`s with explicit `BEGIN; ... COMMIT;` blocks and more DDL afterwards. The explicit `COMMIT`s make deletes durable before the remaining DDL; if a later statement fails the DB is half-migrated.

## Required change

1. For template_graph: if there is any deployment with data, add a corrective migration `ADD COLUMN -> UPDATE ... SET template_graph = "templateGraph"::jsonb -> DROP COLUMN` in separate steps. If all deployments are already past it, document that in the migration README instead.
2. For remove_child_flows: wrap the whole file in one transaction (or split data cleanup and DDL), and document the repair procedure.

## Acceptance criteria

- [ ] No migration can lose flow graph data silently.
- [ ] A failure in a data migration leaves the DB unchanged.
- [ ] The repair procedure is documented.

## Tests

- Apply the migration chain on a copy of a pre-migration DB and compare flow graphs.
- `npm run db:test:setup`

## Notes

- Do not rewrite an already-applied migration in place; add a new one.
