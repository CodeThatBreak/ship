-- GitLab instance default MR labels: applied by the git-host adapter to
-- every merge request it creates through the instance, merged with any
-- node-configured labels. Purely additive — existing rows default to an
-- empty array (no labels applied, today's behavior).

-- AlterTable
ALTER TABLE "gitlab_instances" ADD COLUMN "labels" TEXT[] DEFAULT ARRAY[]::TEXT[];
