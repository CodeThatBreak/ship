-- T25 (DF-05/DF-06): identity constraints for runs.run_ref and hooks.
-- The CREATE/DROP INDEX statements below are exactly what
-- `prisma migrate diff` generates from the schema (@@unique + partial
-- @@unique with where: raw(...), previewFeatures=["partialIndexes"]), so
-- schema and migration cannot drift.
--
-- Dedupe (existing duplicate data would fail the unique indexes): no rows
-- are dropped. For each identity the earliest-created row
-- (tie-break: id) keeps the identity; superseded run/hook rows get a
-- deterministic `:dup:<row id>` suffix on run_ref/node_key derived from
-- their own id, so lookups on the surviving row are unaffected and the
-- superseded rows stay auditable. Superseded template hooks cannot be
-- suffixed (template_id is an FK), so their template_id is nulled — an
-- orphan hook matches no lookup (template lookups require template_id,
-- node lookups require flow_id) and stays inert.

UPDATE "runs" r
SET "run_ref" = r."run_ref" || ':dup:' || r."id"
FROM (
  SELECT "id", ROW_NUMBER() OVER (PARTITION BY "run_ref" ORDER BY "created_at" ASC, "id" ASC) AS rn
  FROM "runs"
) ranked
WHERE ranked."id" = r."id" AND ranked.rn > 1;

UPDATE "hooks" h
SET "node_key" = h."node_key" || ':dup:' || h."id"
FROM (
  SELECT "id", ROW_NUMBER() OVER (PARTITION BY "flow_id", "node_key" ORDER BY "created_at" ASC, "id" ASC) AS rn
  FROM "hooks"
  WHERE "flow_id" IS NOT NULL AND "node_key" IS NOT NULL
) ranked
WHERE ranked."id" = h."id" AND ranked.rn > 1;

UPDATE "hooks" h
SET "template_id" = NULL
FROM (
  SELECT "id", ROW_NUMBER() OVER (PARTITION BY "template_id" ORDER BY "created_at" ASC, "id" ASC) AS rn
  FROM "hooks"
  WHERE "template_id" IS NOT NULL
) ranked
WHERE ranked."id" = h."id" AND ranked.rn > 1;

-- DropIndex
DROP INDEX "idx_runs_run_ref";

-- CreateIndex
CREATE UNIQUE INDEX "runs_run_ref_key" ON "runs"("run_ref");

-- CreateIndex
CREATE UNIQUE INDEX "hooks_flow_node_key_key" ON "hooks"("flow_id", "node_key") WHERE (flow_id IS NOT NULL);

-- CreateIndex
CREATE UNIQUE INDEX "hooks_template_id_key" ON "hooks"("template_id") WHERE (template_id IS NOT NULL);
