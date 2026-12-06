import path from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import { Client } from "pg";
import type { PrismaClient } from "@prisma/client";
import { testShardCount } from "./testShards";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

/** The dockerized test database; `TEST_DATABASE_URL` overrides it. */
const DEFAULT_TEST_DATABASE_URL = "postgresql://devflow:devflow@localhost:5432/devflow_test";

/**
 * Test database helpers (Postgres, dockerized). The vitest globalSetup migrates
 * the base database, then provisions one `TEMPLATE` copy per worker when
 * sharding is on; the db project's `setupFiles` entry points each worker at its
 * copy before the test file loads. Per-file state cleanup is `truncateAll` in a
 * `beforeAll`.
 */

/** Point `DATABASE_URL` at `url`. */
export const assignDatabaseUrl = (url: string): void => {
  process.env.DATABASE_URL = url;
};

/** The base (unsharded) test database URL. */
export const baseTestDatabaseUrl = (): string =>
  (process.env.TEST_DATABASE_URL ?? DEFAULT_TEST_DATABASE_URL).trim();

/**
 * Resolve this process's test database URL: the base database when sharding is
 * off (or no worker id is set, i.e. the main process), else the worker's own
 * copy — `_w<poolId>`, provisioned by `provisionTestDatabases`.
 */
export const testDatabaseUrl = (): string => {
  const base = baseTestDatabaseUrl();
  if (testShardCount() === 1) return base;
  const poolId = process.env.VITEST_POOL_ID;
  return poolId ? `${base}_w${poolId}` : base;
};

/** Point the process at the default test database. */
export const assignTestDatabase = (): void => {
  assignDatabaseUrl(testDatabaseUrl());
};

/**
 * Reset the test DB between test files: truncate every table and re-seed the
 * built-in templates. Call from each DB-touching test file's `beforeAll`
 * (the `db` import must happen first so the facade exists).
 */
export const resetTestDatabase = async (): Promise<void> => {
  const { prisma } = await import("@/lib/db/prismaClient");
  await truncateAll(prisma);
  const { TemplateSeeder } = await import("@/lib/db/templateSeeder");
  await new TemplateSeeder().seed(prisma);
};

/**
 * Push the current Prisma schema into the test database (idempotent).
 * Used by vitest `globalSetup`.
 */
export const migrateTestDatabase = (): void => {
  execFileSync(
    process.execPath,
    [
      path.join(repoRoot, "node_modules/prisma/build/index.js"),
      "migrate",
      "deploy",
      "--config",
      path.join(repoRoot, "prisma7.config.ts"),
    ],
    {
      cwd: repoRoot,
      stdio: "inherit",
      env: { ...process.env, DATABASE_URL: baseTestDatabaseUrl() },
    },
  );
};

/** The base database's name, read off its URL (no `TEST_DATABASE_URL` sharding). */
const baseDatabaseName = (): string => new URL(baseTestDatabaseUrl()).pathname.replace(/^\//, "");

/** Run `fn` against the `postgres` maintenance database (`CREATE`/`DROP` need it). */
const withAdminClient = async <T>(fn: (client: Client) => Promise<T>): Promise<T> => {
  const adminUrl = new URL(baseTestDatabaseUrl());
  adminUrl.pathname = "/postgres";
  const client = new Client({ connectionString: adminUrl.toString() });
  await client.connect();
  try {
    return await fn(client);
  } finally {
    await client.end();
  }
};

/**
 * Create one database per worker from the migrated base. A `TEMPLATE` copy
 * carries the schema, the `_prisma_migrations` ledger and the seeded template
 * catalog, so no per-worker migration or re-seed runs. No-op when sharding is
 * off (`shards === 1`).
 */
export const provisionTestDatabases = async (shards: number): Promise<void> => {
  if (shards === 1) return;
  const base = baseDatabaseName();
  await withAdminClient(async (client) => {
    // a TEMPLATE copy requires no other session on the template database
    await client.query(
      "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()",
      [base],
    );
    for (let shard = 1; shard <= shards; shard += 1) {
      const worker = `${base}_w${shard}`;
      await client.query(`DROP DATABASE IF EXISTS "${worker}" WITH (FORCE)`);
      await client.query(`CREATE DATABASE "${worker}" TEMPLATE "${base}"`);
    }
  });
};

/**
 * Drop the per-worker databases after the run. A cleanup failure warns rather
 * than failing an otherwise green run (the next run drops stale shards first).
 */
export const dropTestDatabases = async (shards: number): Promise<void> => {
  if (shards === 1) return;
  const base = baseDatabaseName();
  try {
    await withAdminClient(async (client) => {
      for (let shard = 1; shard <= shards; shard += 1) {
        await client.query(`DROP DATABASE IF EXISTS "${base}_w${shard}" WITH (FORCE)`);
      }
    });
  } catch (error) {
    console.warn(`[test-db] could not drop shard databases: ${String(error)}`);
  }
};

const TRUNCATABLE_TABLES = [
  "jobs",
  "plan_steps",
  "events",
  "messages",
  "runs",
  "artifacts",
  "comments",
  "branches",
  "nodes",
  "hooks",
  "hook_deliveries",
  "flows",
  "flow_template_edges",
  "flow_template_nodes",
  "node_templates",
  "flow_templates",
  "worktree_removals",
  "settings",
  "gitlab_instances",
  "jira_instances",
  "repos",
  "tasks",
] as const;

/**
 * Truncate every table between test files (fast — one statement, no
 * per-file database provisioning). Keeps `prisma migrate deploy` output.
 */
export const truncateAll = async (prisma: PrismaClient): Promise<void> => {
  const tables = TRUNCATABLE_TABLES.map((t) => `"${t}"`).join(", ");
  await prisma.$executeRawUnsafe(
    `TRUNCATE TABLE ${tables} RESTART IDENTITY CASCADE`,
  );
};


