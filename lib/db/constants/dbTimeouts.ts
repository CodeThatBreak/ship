import 'server-only';

/**
 * T26 pool/transaction timeouts (DF-13, R21).
 *
 * Pool bounds (`lib/db/prismaClient.ts`): every pooled connection gets a
 * server-side `statement_timeout` (via the pg startup `options` param) so a
 * single stuck statement (lock wait, saturated pool) fails instead of hanging
 * a request/worker forever, and `connectionTimeoutMillis` bounds how long a
 * caller waits for a free pooled connection (pg default is infinite).
 * 30 s statement / 10 s checkout: our statements are indexed CRUD that
 * complete in milliseconds locally — the budgets are generous headroom for a
 * loaded or remote database, but still bounded.
 */
export const DB_POOL_TIMEOUTS = {
  CONNECTION_TIMEOUT_MS: 10_000,
  STATEMENT_TIMEOUT_MS: 30_000,
} as const;

/**
 * Interactive-transaction budgets for the known-large sequences (flow
 * create/delete, template create/save/import/delete): Prisma 7 defaults are
 * `maxWait` 2000 ms / `timeout` 5000 ms, which large multi-table writes can
 * exceed on a loaded or remote DB (P2028). 30 s `timeout` (6× default) covers
 * dozens of sequential statements plus remote round-trips; 10 s `maxWait`
 * (5× default) lets a transaction queued behind a saturated 10-connection
 * pool wait for short transactions ahead of it to drain instead of aborting.
 */
export const LARGE_TRANSACTION_BUDGET = {
  timeout: 30_000,
  maxWait: 10_000,
} as const;
