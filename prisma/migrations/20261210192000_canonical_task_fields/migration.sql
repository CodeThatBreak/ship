-- CanonicalTaskFields (docs/canonical-task-fields-plan.md, PR 2): purely
-- additive — the verbatim `status` / `priority` / `issue_type` columns and
-- every existing row value are untouched; the new canonical columns default
-- to 'unknown' and are backfilled below over the standard Jira vocabulary
-- (the same ordered, first-match-wins ILIKE patterns as
-- lib/engine/tasks/mapping/constants/jiraDefaultRules.ts). User-authored
-- instance rules never re-backfill old rows — the next build re-materializes
-- with live mapping.

-- AlterTable
ALTER TABLE "tasks" ADD COLUMN     "canonical_issue_type" TEXT NOT NULL DEFAULT 'unknown',
ADD COLUMN     "canonical_priority" TEXT NOT NULL DEFAULT 'unknown',
ADD COLUMN     "canonical_status" TEXT NOT NULL DEFAULT 'unknown';

-- AlterTable
ALTER TABLE "jira_instances" ADD COLUMN     "field_mappings" JSONB;

-- Backfill: canonical_status (rules in precedence order, ELSE 'unknown').
UPDATE "tasks" SET "canonical_status" = CASE
  WHEN "status" ILIKE '%done%' OR "status" ILIKE '%closed%' OR "status" ILIKE '%resolved%' OR "status" ILIKE '%complete%' OR "status" ILIKE '%merged%' THEN 'done'
  WHEN "status" ILIKE '%review%' THEN 'in_review'
  WHEN "status" ILIKE '%progress%' OR "status" ILIKE '%testing%' OR "status" ILIKE '%in dev%' THEN 'in_progress'
  WHEN "status" ILIKE '%block%' OR "status" ILIKE '%fail%' OR "status" ILIKE '%error%' THEN 'blocked'
  WHEN "status" ILIKE '%wait%' OR "status" ILIKE '%pending%' OR "status" ILIKE '%hold%' OR "status" ILIKE '%stale%' THEN 'blocked'
  WHEN "status" ILIKE '%todo%' OR "status" ILIKE '%to do%' OR "status" ILIKE '%backlog%' OR "status" ILIKE '%open%' OR "status" ILIKE '%new%' THEN 'todo'
  ELSE 'unknown'
END;

-- Backfill: canonical_priority ("highest" precedes "high", "lowest" precedes
-- "low" — the shorter pattern must not swallow the longer label).
UPDATE "tasks" SET "canonical_priority" = CASE
  WHEN "priority" ILIKE '%highest%' OR "priority" ILIKE '%critical%' OR "priority" ILIKE '%urgent%' THEN 'highest'
  WHEN "priority" ILIKE '%high%' THEN 'high'
  WHEN "priority" ILIKE '%medium%' OR "priority" ILIKE '%moderate%' THEN 'medium'
  WHEN "priority" ILIKE '%lowest%' THEN 'lowest'
  WHEN "priority" ILIKE '%low%' THEN 'low'
  ELSE 'unknown'
END;

-- Backfill: canonical_issue_type ("sub-task" precedes "task" — "sub-task"
-- contains "task", so the bare rule would swallow it).
UPDATE "tasks" SET "canonical_issue_type" = CASE
  WHEN "issue_type" ILIKE '%sub-task%' OR "issue_type" ILIKE '%subtask%' THEN 'subtask'
  WHEN "issue_type" ILIKE '%bug%' THEN 'bug'
  WHEN "issue_type" ILIKE '%story%' THEN 'story'
  WHEN "issue_type" ILIKE '%epic%' THEN 'epic'
  WHEN "issue_type" ILIKE '%feature%' THEN 'feature'
  WHEN "issue_type" ILIKE '%task%' THEN 'task'
  ELSE 'unknown'
END;
