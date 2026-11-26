-- Persist the flow's current worktree branch so list reads do not probe git.
ALTER TABLE "flows" ADD COLUMN "worktree_branch" TEXT;

-- Best-effort backfill for flows whose MR already established the branch name.
-- The startup worktree sweep reconciles this against the live worktree.
UPDATE "flows"
SET "worktree_branch" = "mr_branch"
WHERE "worktree_branch" IS NULL
  AND "mr_branch" IS NOT NULL;
