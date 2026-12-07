-- Remove obsolete sub-plan branch scoping and per-branch run attribution.
-- Branch fact rows remain the active home for declarative agent branch/MR facts.

-- DropForeignKey
ALTER TABLE "runs" DROP CONSTRAINT "runs_branch_id_fkey";

-- AlterTable
ALTER TABLE "plan_steps" DROP COLUMN "branch";

-- AlterTable
ALTER TABLE "runs" DROP COLUMN "branch_id";
