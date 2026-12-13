# Prisma migrations — rules and known hazards

Migrations live in `prisma/migrations/` and are applied in filename order with
`prisma migrate deploy` (`npm run db:migrate`; the test database is built the
same way by `npm run db:test:setup`). A failed migration is marked failed in
`_prisma_migrations` and is **never rolled back automatically** — it must be
repaired by hand (see DF-12 below).

## Rules for future migrations

1. **One transaction per migration file.** `prisma migrate deploy` wraps each
   migration in a transaction by default. Do not defeat that with explicit
   transaction-control statements (`BEGIN;` / `COMMIT;` as standalone
   statements): an explicit `COMMIT` ends the wrapping transaction early, and
   everything after it runs autocommitted, statement by statement. A failure
   there leaves the database half-migrated while Prisma records the migration
   as failed. (A `BEGIN … END` inside a `DO $$ … $$` PL/pgSQL block is not
   transaction control and is fine.)
2. **Never edit an applied migration.** Prisma stores a checksum per applied
   migration in `_prisma_migrations.checksum`; the stored value is the SHA-256
   of the migration file's bytes (verified against all 25 migrations on a
   scratch deploy, 2026-12-13). Editing any byte of an already-applied
   `migration.sql` changes the checksum and `prisma migrate deploy` then fails
   on every database that has applied it. To change direction, add a **new**
   migration later in the chain.
3. **No destructive drop without a backfill step first, in the same migration,
   before the drop.** Renaming or replacing a populated column is:
   add the new column → `UPDATE … SET new = old` → only then drop the old
   column. A drop with no preceding copy is silent data loss (see DF-11).
4. **Separate large data cleanup from DDL.** If a migration must delete or
   rewrite many rows before DDL can run (e.g. narrowing an enum), prefer two
   migrations — cleanup first, DDL second — so a failure in either leaves a
   clean, diagnosable state instead of a mixture of durable deletes and
   half-applied DDL. Keep cleanup statements idempotent where possible
   (`ON CONFLICT DO NOTHING`, guarded `UPDATE`s), following the
   `20261116100000_builtin_template_seed` precedent.
5. **Enum narrowing/removal is destructive.** Postgres cannot cast rows that
   still hold removed enum values; the cleanup that removes those rows must be
   verified complete before the enum swap runs.

## DF-11 — `20261115152001_template_graph_map` dropped flow graph snapshots

**What it did** (9 lines, header warned "All the data in the column will be
lost"):

```sql
ALTER TABLE "flows" DROP COLUMN "templateGraph",
ADD COLUMN     "template_graph" JSONB;
```

Every flow that existed when this migration ran had its creation-time graph
snapshot (`flows."templateGraph"`) dropped and replaced with an empty
`template_graph` (NULL). That data is **unrecoverable from the database** —
the only copies are pre-migration backups.

**Why there is no corrective migration.** A corrective
`ADD COLUMN → UPDATE … SET template_graph = "templateGraph" → DROP COLUMN`
added now cannot help any deployment:

- On any database that has run `prisma migrate deploy` at or past
  `20261115152001`, the source column no longer exists.
- On a hypothetical database still before it, `migrate deploy` applies the
  chain in order — the destructive migration runs first, and only then would
  a later corrective run, by which time the column is already gone.

And the migration file itself must not be edited (rule 2: checksum).

A template-join backfill (`UPDATE flows SET template_graph = <graph assembled
from flow_templates/flow_template_nodes/flow_template_edges> WHERE
template_graph IS NULL`) was considered and rejected for T32:

- Assembling a snapshot in SQL must reproduce `TemplateStore.graph()` +
  `serializeFlowTemplateGraph()` exactly: `defKey` is the catalog **key** for
  built-ins but the row **id** for declarative kinds
  (`templateStore/utils/ormRows.ts`), `label` falls back to the node
  template's name, node/flow triggers are normalized in TypeScript
  (`nodeTriggerFromRow`, and `flowTrigger` — whose default `taskType` depends
  on the runtime task-provider registry). None of that is faithfully
  expressible as static migration SQL.
- It would silently change semantics: flows with `template_id IS NULL` would
  be frozen to today's `tpl_sdlc_loop`, and flows whose template was edited
  after creation would have the _edited_ graph frozen in, indistinguishable
  from a true creation-time snapshot.

**Behavior today.** Flows created through `flowFactory.create` persist a
snapshot in the creation transaction (`persistFlowGraphSnapshot`), so new
flows are unaffected. `TemplateStore.graphForFlow`
(`lib/engine/templates/templateStore/templateStore.ts`) returns the snapshot
when present; for legacy rows with NULL `template_graph` it falls back to the
**live** template (`flows.template_id`, defaulting to `tpl_sdlc_loop`). So a
legacy flow runs against whatever its template currently is — structurally
editing a template is refused while any flow on it is active
(`assertNotRunning`), but edits made after flows finish, and position-only
updates at any time, do reach legacy flows. The fallback is silent.

**Recovery (only path).** Restore a pre-`20261115152001` backup into a scratch
database, extract `id → "templateGraph"`, and
`UPDATE flows SET template_graph = …` per flow id on the live database. No
deployment that is past this migration can recover the snapshots any other
way. (Reproduced on scratch 2026-12-13: a flow inserted with a
`"templateGraph"` value had `template_graph = NULL` and no `templateGraph`
column after applying this migration.)

## DF-12 — `20261123000000_remove_child_flows` partial transaction

**What it did.** Data cleanup first (lines 8–27: nulling `sub_flow_id` /
`parent_flow_id`, then FK-ordered `DELETE`s of `step`/`split` flows and their
owned rows), then two enum swaps each wrapped in explicit `BEGIN; … COMMIT;`
(lines 32–40 `flow_kind` → `'sdlc'` only; lines 43–49 `job_kind` — the `jobs`
table and its enum come from `20261118173302_step03_…`), then bare DDL
(lines 52–79: drop FKs, indexes, columns, `step_merges` table, and the
`step_merge_status` type) with no transaction wrapping at all.

**Failure shape.** The explicit `COMMIT`s end Prisma's wrapping transaction
early, so a failure in the trailing DDL leaves earlier work durable — deletes
committed, some DDL applied, Prisma's `_prisma_migrations` row unfinished. The
trailing statements are **not idempotent**: none of the `DROP CONSTRAINT` /
`DROP INDEX` / `DROP COLUMN` / `DROP TABLE` / `DROP TYPE` statements use
`IF EXISTS`, so a blind `migrate deploy` retry fails at the first statement
that already landed. (The cleanup `DELETE`s/`UPDATE`s and the two enum-swap
blocks are re-runnable in isolation: the deletes match 0 rows once done, and
each enum block is atomic under its own `BEGIN`/`COMMIT` and references types
(`flow_kind_new`, `job_kind_new`, `*_old`) that only exist mid-block.)

### Repair procedure for a half-applied `20261123000000_remove_child_flows`

Do not improvise against production. Work on a copy/scratch database first.

1. **Stop writers.** Drain/stop the app and worker so nothing writes while
   you inspect and repair. Take a backup.
2. **Detect the failed row:**

   ```sql
   SELECT migration_name, started_at, finished_at, rolled_back_at
   FROM _prisma_migrations
   WHERE migration_name = '20261123000000_remove_child_flows';
   ```

   `finished_at IS NULL` (and `rolled_back_at IS NULL`) means Prisma recorded
   a failure. `prisma migrate status` shows the same state.

3. **Inventory what actually landed** — do not assume from the failure point;
   the explicit `COMMIT`s make ordering unreliable:

   ```sql
   -- data cleanup landed? (both should be 0 if lines 8–27 committed)
   SELECT count(*) FROM flows WHERE kind <> 'sdlc';
   SELECT column_name FROM information_schema.columns
   WHERE (table_name = 'flows' AND column_name = 'parent_flow_id')
      OR (table_name = 'plan_steps' AND column_name = 'sub_flow_id');
   SELECT to_regclass('step_merges') AS step_merges_table,
          (SELECT typname FROM pg_type WHERE typname = 'step_merge_status') AS status_type,
          (SELECT typname FROM pg_type WHERE typname IN ('flow_kind_new','flow_kind_old','job_kind_new','job_kind_old')) AS leftover_types;
   SELECT enumlabel FROM pg_enum e JOIN pg_type t ON t.oid = e.enumtypid
   WHERE t.typname IN ('flow_kind', 'job_kind') ORDER BY t.typname, e.enumsortorder;
   ```

   Also check the constraints/indexes named at lines 52–67
   (`flows_parent_flow_id_fkey`, `plan_steps_sub_flow_id_fkey`,
   `step_merges_*_fkey`, `idx_flows_parent`, `idx_plan_steps_sub_flow`).

4. **Apply only the missing statements**, manually in `psql`, in the file's
   original order, skipping anything the inventory shows as already done.
   For already-landed drops use the `IF EXISTS` form instead of re-running
   the original statement, e.g. `ALTER TABLE "flows" DROP COLUMN IF EXISTS
"parent_flow_id";`. If an enum-swap block did not commit, re-run that
   whole block as written (it is atomic); if it committed (single-value enum,
   no `*_new`/`*_old` types left), skip it. If the cleanup did not commit,
   re-run lines 8–27 as written — but note lines 10–11 reference
   `parent_flow_id`/`sub_flow_id`, so they must run **before** the column
   drops, exactly as in the file.
5. **Mark the migration applied** once the database matches the
   post-migration state:

   ```bash
   prisma migrate resolve --applied 20261123000000_remove_child_flows --config prisma7.config.ts
   ```

   `migrate resolve` only touches `_prisma_migrations` bookkeeping; it never
   runs or undoes SQL. The alternative,
   `prisma migrate resolve --rolled-back 20261123000000_remove_child_flows`,
   is correct **only** when the inventory proves nothing persisted — it
   deletes the failed row so `migrate deploy` re-runs the whole file. Never
   use it after an explicit `COMMIT` has landed statements: those deletes/DDL
   are durable and a full re-run will fail on the non-idempotent drops.

6. **Verify and resume:** `prisma migrate status` must be clean, then
   `prisma migrate deploy` applies any later pending migrations. Restart the
   app/worker only after status is clean.

## Verifying chain health

```bash
# scratch copy first — never experiment on the demo (devflow) database
DATABASE_URL=postgresql://devflow:devflow@localhost:5432/devflow_scratch \
  npx prisma migrate deploy --config prisma7.config.ts
DATABASE_URL=postgresql://devflow:devflow@localhost:5432/devflow_scratch \
  npx prisma migrate status --config prisma7.config.ts   # "Database schema is up to date!"
npm run db:test:setup                                    # rebuilds devflow_test via the same chain
```

Checksum sanity: `_prisma_migrations.checksum` equals
`sha256sum prisma/migrations/<name>/migration.sql` for every applied
migration. Any mismatch means a file was edited after application (rule 2) —
stop and restore the file, do not `migrate resolve` around it.
