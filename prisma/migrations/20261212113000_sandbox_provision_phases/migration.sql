-- Sandbox provisioning phase tracking: which step (pull / create / install /
-- start / health) is running right now (`phase`), plus per-step timing
-- (`phases` JSONB — { startedAt, finishedAt, durationMs } per phase). The
-- phase vocabulary is a TEXT column (authored in sandboxVocabulary.ts,
-- Zod-validated at the row boundary) — deliberately not a Postgres enum.

-- AlterTable: sandboxes — provisioning phase stamps
ALTER TABLE "sandboxes" ADD COLUMN "phase" TEXT;
ALTER TABLE "sandboxes" ADD COLUMN "phases" JSONB;
