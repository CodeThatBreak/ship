import 'server-only';

import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { config } from '../config';
import { DB_POOL_TIMEOUTS } from './constants/dbTimeouts';

/**
 * The application PrismaClient — the ONLY process-pinned service (decision
 * Q9). Prisma's connection pool must be one-per-process and survive `next
 * dev` HMR, so the instance is pinned on `globalThis` inline
 * (`Symbol.for("devflow.singleton.prisma")`). Every other service is either a plain
 * module const or constructor-injected from the composition roots
 * (`lib/composition/container.ts`, `lib/composition/processServices.ts`);
 * the arch test `tests/architecture/noProcessSingletonOutsideDb.test.ts`
 * enforces the boundary.
 *
 * The session timezone is pinned to UTC: `@prisma/adapter-pg` normalizes
 * timestamptz text by replacing the numeric offset with `+00:00`, so under a
 * non-UTC session zone every raw-query timestamp read would be skewed by the
 * offset while the stored instant stays correct. With the session pinned, the
 * wire format is always `+00`, and JS Dates carry the true instants.
 */

const PRISMA_SLOT = Symbol.for('devflow.singleton.prisma');

const createPrismaClient = (): PrismaClient => {
  const url = new URL(config.db.url());
  // `options` is the pg startup-parameter string (per connection, incl.
  // interactive-tx connections — verified against the test DB): pin the
  // session timezone (see header) and bound every statement server-side
  // (T26/R21) so a stuck query fails instead of hanging its caller.
  url.searchParams.set(
    'options',
    `-c timezone=UTC -c statement_timeout=${DB_POOL_TIMEOUTS.STATEMENT_TIMEOUT_MS}`
  );
  const adapter = new PrismaPg({
    connectionString: url.toString(),
    // Bound the pool-checkout wait too (pg default: infinite).
    connectionTimeoutMillis: DB_POOL_TIMEOUTS.CONNECTION_TIMEOUT_MS,
  });
  return new PrismaClient({ adapter });
};

const globalSlots = globalThis as Record<PropertyKey, unknown>;
if (globalSlots[PRISMA_SLOT] == null) globalSlots[PRISMA_SLOT] = createPrismaClient();

export const prisma = globalSlots[PRISMA_SLOT] as PrismaClient;
