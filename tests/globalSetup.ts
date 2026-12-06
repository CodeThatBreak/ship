import {
  dropTestDatabases,
  migrateTestDatabase,
  provisionTestDatabases,
  testDatabaseUrl,
} from "./helpers/testDatabase";
import { testShardCount } from "./helpers/testShards";

/**
 * Vitest globalSetup: migrate the base test database once, then (when sharding
 * is on) provision one `TEMPLATE` copy per worker, dropping them on teardown.
 * Per-file cleanup stays `truncateAll` (tests/helpers/testDatabase.ts) — fast,
 * no per-file provisioning.
 */
export default async function globalSetup(): Promise<() => Promise<void>> {
  process.env.DATABASE_URL = testDatabaseUrl();
  migrateTestDatabase();
  const shards = testShardCount();
  try {
    await provisionTestDatabases(shards);
  } catch (error) {
    const cause = error instanceof Error ? error.message : String(error);
    // Vitest's globalSetup error printer collapses into a source-map TypeError,
    // so report the fix directly instead of throwing.
    console.error(
      `[test-db] could not provision ${shards} per-worker test databases: ${cause}\n` +
        "The test role needs CREATE DATABASE (e.g. ALTER ROLE devflow CREATEDB). " +
        "Alternatively set TEST_DATABASE_URL to run the db project serially against one database.",
    );
    process.exit(1);
  }
  return async () => {
    await dropTestDatabases(shards);
  };
}
