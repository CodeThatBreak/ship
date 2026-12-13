-- T24 (DF-04/DF-08/DF-18): hot-query indexes + due-wait partial index.
-- The partial index is schema-native (@@index(..., where: raw(...)) with
-- previewFeatures=["partialIndexes"]) — this SQL is exactly what
-- `prisma migrate diff` generates from the schema, so no drift.

-- CreateIndex
CREATE INDEX "idx_flows_updated_at" ON "flows"("updated_at");

-- CreateIndex
CREATE INDEX "idx_nodes_waiting_due" ON "nodes"("status", "wait_until") WHERE (status = 'waiting');

-- CreateIndex
CREATE INDEX "idx_jobs_flow" ON "jobs"("flow_id");

-- CreateIndex
CREATE INDEX "idx_jobs_status_lease_until" ON "jobs"("status", "lease_until");
