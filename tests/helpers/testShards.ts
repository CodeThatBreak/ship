import os from "node:os";

/** Upper bound on the per-worker test databases a sharded run provisions. */
export const MAX_TEST_SHARDS = 8;

/**
 * Per-worker databases a `db`-project run provisions — also the `maxWorkers`
 * the Vitest config pins both projects to, so `VITEST_POOL_ID` always falls in
 * `1..N`. An explicit `TEST_DATABASE_URL` opts out of sharding: one shared
 * database, serial files (the pre-sharding behavior, for CI setups that hand
 * the suite a single prepared database).
 */
export const testShardCount = (): number => {
  if (process.env.TEST_DATABASE_URL) return 1;
  return Math.min(Math.max(2, os.availableParallelism() - 1), MAX_TEST_SHARDS);
};
