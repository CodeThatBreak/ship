-- AlterTable
ALTER TABLE "events" ADD COLUMN     "activity_group" TEXT,
ADD COLUMN     "attempt_id" TEXT,
ADD COLUMN     "code" TEXT,
ADD COLUMN     "correlation_id" TEXT;
