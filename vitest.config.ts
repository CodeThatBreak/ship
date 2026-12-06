import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";
import { testShardCount } from "./tests/helpers/testShards";

/**
 * Unit tests for lib/ (server-only modules). "server-only" throws outside a
 * React server bundle, so it is aliased to an empty stub under vitest.
 *
 * The suite is split into two projects:
 *  - `unit` — no shared-database access.
 *  - `db`   — touches Postgres and truncates the tables in `beforeAll`, so no
 *             two files may share a database at once.
 *
 * A DB-touching test file MUST import `tests/helpers/testDatabase` (or
 * `tests/helpers/rawTestDb`) to signal the partition. That import is the
 * classifier below — there is no second list to keep in sync.
 *
 * Sharded runs (`TEST_DATABASE_URL` unset) give each worker its own `TEMPLATE`
 * copy of the test database (`devflow_test_w<N>`, provisioned by `globalSetup`),
 * so `db` files parallelize like `unit` ones — and the two projects share one
 * task group, so they overlap instead of running back to back. With an explicit
 * `TEST_DATABASE_URL` the suite falls back to that single database and serial
 * `db` files.
 *
 * The file lists are computed once per run, so `vitest --watch` needs a restart
 * to pick up a brand-new test file (an existing file's edits are watched).
 */
const repoRoot = fileURLToPath(new URL(".", import.meta.url));
const TEST_DIRS = ["lib", "tests"];
const DB_HELPER_IMPORT = /helpers\/(testDatabase|rawTestDb)/;

const SHARDS = testShardCount();
const SHARDED = SHARDS > 1;

const collectTestFiles = (dir: string): string[] =>
  readdirSync(path.join(repoRoot, dir), { withFileTypes: true }).flatMap((entry) => {
    const rel = path.join(dir, entry.name);
    if (entry.isDirectory()) return collectTestFiles(rel);
    return /\.test\.tsx?$/.test(entry.name) ? [rel] : [];
  });

const testFiles = TEST_DIRS.flatMap(collectTestFiles);

const usesSharedDb = (file: string): boolean =>
  DB_HELPER_IMPORT.test(readFileSync(path.join(repoRoot, file), "utf8"));

const dbTestFiles = testFiles.filter(usesSharedDb);
const unitTestFiles = testFiles.filter((file) => !usesSharedDb(file));

export default defineConfig({
  // component tests import .tsx panels; tsconfig's `jsx: preserve` otherwise
  // leaves JSX in the source and Vite's import analysis rejects it
  oxc: { jsx: { runtime: "automatic" } },
  resolve: {
    alias: {
      "server-only": fileURLToPath(new URL("./tests/server-only-stub.ts", import.meta.url)),
      // mirror tsconfig's `@/*` → `./*`
      "@": fileURLToPath(new URL(".", import.meta.url)),
    },
  },
  test: {
    environment: "node",
    projects: [
      {
        extends: true,
        test: {
          name: "unit",
          include: unitTestFiles,
          // Sharded runs share one task group with `db`, and a group has a
          // single worker count — pin both to the shard count so they overlap.
          ...(SHARDED ? { maxWorkers: SHARDS } : {}),
        },
      },
      {
        extends: true,
        test: {
          name: "db",
          include: dbTestFiles,
          // Point DATABASE_URL at the worker's shard before the test file's
          // static imports can pin the Prisma client to the base database.
          setupFiles: [fileURLToPath(new URL("./tests/setup/assignTestDatabase.ts", import.meta.url))],
          // Push the Prisma schema into the dockerized test database once per
          // run, then provision the per-worker copies. Per-file cleanup is
          // `truncateAll` (tests/helpers/testDatabase.ts).
          globalSetup: [fileURLToPath(new URL("./tests/globalSetup.ts", import.meta.url))],
          // Sharded: each worker owns a database, so files parallelize. Fallback
          // (explicit TEST_DATABASE_URL): one shared database, one file at a
          // time (`fileParallelism: false` forces maxWorkers = 1 in vitest v5).
          maxWorkers: SHARDS,
          fileParallelism: SHARDED,
        },
      },
    ],
  },
});
