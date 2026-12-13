/**
 * Database.transaction budget forwarding (T26/DF-13): explicit opts reach
 * `prisma.$transaction(fn, opts)`; omitting them keeps the Prisma defaults.
 * Unit test — `$transaction` is spied on the real client, never executed.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

import { LARGE_TRANSACTION_BUDGET } from './constants/dbTimeouts';
import { Database } from './database';
import { prisma } from './prismaClient';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('Database.transaction budgets', () => {
  it('forwards timeout/maxWait opts to prisma.$transaction', async () => {
    const seen: unknown[][] = [];
    vi.spyOn(prisma, '$transaction').mockImplementation((...args: unknown[]) => {
      seen.push(args);
      return Promise.resolve('tx-result');
    });
    const database = new Database(prisma);

    await expect(
      database.transaction(async () => 'unused', undefined, LARGE_TRANSACTION_BUDGET)
    ).resolves.toBe('tx-result');

    expect(seen).toHaveLength(1);
    expect(seen[0]?.[1]).toEqual(LARGE_TRANSACTION_BUDGET);
  });

  it('calls prisma.$transaction without opts when none are given', async () => {
    const seen: unknown[][] = [];
    vi.spyOn(prisma, '$transaction').mockImplementation((...args: unknown[]) => {
      seen.push(args);
      return Promise.resolve('tx-result');
    });
    const database = new Database(prisma);

    await expect(database.transaction(async () => 'unused')).resolves.toBe('tx-result');

    expect(seen).toHaveLength(1);
    expect(seen[0]).toHaveLength(1);
  });
});
