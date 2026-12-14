-- Step / sandbox execution timing (backend-held events so actual durations
-- are queryable): nodes get claim/terminal stamps, sandboxes get lifecycle
-- stamps. Nullable columns — legacy rows simply have no timing.

-- AlterTable: nodes — step wall-clock timing written only by TransitionAuthority
ALTER TABLE "nodes" ADD COLUMN "started_at" TIMESTAMPTZ;
ALTER TABLE "nodes" ADD COLUMN "finished_at" TIMESTAMPTZ;

-- AlterTable: sandboxes — provisioning/ready/destroy lifecycle timing
ALTER TABLE "sandboxes" ADD COLUMN "provision_started_at" TIMESTAMPTZ;
ALTER TABLE "sandboxes" ADD COLUMN "ready_at" TIMESTAMPTZ;
ALTER TABLE "sandboxes" ADD COLUMN "destroyed_at" TIMESTAMPTZ;
