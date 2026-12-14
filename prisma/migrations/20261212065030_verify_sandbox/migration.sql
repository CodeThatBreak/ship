-- CreateEnum
CREATE TYPE "sandbox_status" AS ENUM ('provisioning', 'running', 'destroying', 'done', 'failed');

-- AlterEnum
ALTER TYPE "node_template_kind" ADD VALUE 'verify';

-- CreateTable
CREATE TABLE "sandboxes" (
    "id" TEXT NOT NULL,
    "flow_id" TEXT NOT NULL,
    "node_id" TEXT,
    "provider" TEXT NOT NULL DEFAULT 'docker',
    "handle" TEXT NOT NULL,
    "status" "sandbox_status" NOT NULL DEFAULT 'provisioning',
    "base_url" TEXT,
    "spec" JSONB,
    "error" TEXT,
    "created_at" TIMESTAMPTZ NOT NULL,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "sandboxes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "idx_sandboxes_flow" ON "sandboxes"("flow_id");

-- CreateIndex
CREATE INDEX "idx_sandboxes_status" ON "sandboxes"("status");

-- AddForeignKey
ALTER TABLE "sandboxes" ADD CONSTRAINT "sandboxes_flow_id_fkey" FOREIGN KEY ("flow_id") REFERENCES "flows"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
