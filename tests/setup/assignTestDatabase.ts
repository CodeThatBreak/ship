import { assignTestDatabase } from "../helpers/testDatabase";

/**
 * `db`-project setup file: point `DATABASE_URL` at this worker's shard before
 * the test file (and its static imports) are evaluated.
 *
 * Test files also call `assignTestDatabase()` themselves, but that runs in the
 * module body — after static imports. A helper imported at the top (`flowHarness`
 * pulling `@/lib/db/app`, say) would otherwise construct the process-pinned
 * Prisma client against the inherited base URL, and every such file would
 * silently share one database.
 */
assignTestDatabase();
