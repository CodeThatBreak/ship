-- Runs once on first container boot (empty data volume): provision the
-- vitest database alongside the app/demo database.
CREATE DATABASE devflow_test;

-- Sharded vitest runs copy this database once per worker
-- (`CREATE DATABASE devflow_test_w<N> TEMPLATE devflow_test`), so the app role
-- needs CREATE DATABASE. POSTGRES_USER is a superuser by default; this keeps
-- non-superuser setups working.
ALTER ROLE devflow CREATEDB;
