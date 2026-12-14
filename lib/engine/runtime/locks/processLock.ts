import 'server-only';

import pg from 'pg';
import { config } from '../../../config';
import { moduleLogger } from '../../../logging/logger';
import { PROCESS_LOCK_KEY } from './constants/processLockKey';
import type { ProcessLockOptions } from './types/processLockOptions';

const logger = moduleLogger('process-lock');

/**
 * ProcessLock — the Postgres advisory lock that makes "keep one server
 * running" code instead of a runbook line (step 03, Invariants 2 + 7). The
 * poller, reconciler and job sweeps refuse to run unless THIS process holds
 * the lock; a second worker (duplicate deploy, dev accident) simply does not
 * acquire and idles.
 *
 * The lock lives on ONE dedicated `pg` connection, not Prisma's pool: an
 * advisory lock is session-scoped, and a pooled connection can be closed or
 * reused by unrelated queries at any time — the pool cannot be trusted to
 * keep holding it. The dedicated client stays connected for the process's
 * lifetime (released on shutdown); if it dies, Postgres drops the lock and
 * another worker may take over.
 *
 * Must never: run time-driven engine work without holding the lock, hold the
 * lock on a pooled/shared connection, or block on `pg_advisory_lock` (the
 * try-variant fails fast — a non-holder logs once and idles).
 *
 * Liveness (T02): `held` alone (`client !== null`) is not proof — a killed
 * session drops the lock server-side while this process still holds a dead
 * client. `error`/`end` handlers clear the held state and fire `onLost`
 * (a clean disconnect emits `end`, not a throwing `error`, so both are
 * needed), and {@link ProcessLock.verifyHeld} re-checks `pg_locks` on the
 * lock's own connection before each tick.
 */
export class ProcessLock {
  private client: pg.Client | null = null;
  private heldSince: Date | null = null;

  constructor(private readonly options: ProcessLockOptions = {}) {}

  /** Whether THIS process holds the writer lock. */
  get held(): boolean {
    return this.client !== null;
  }

  /** When this process acquired the lock (null when not held). */
  get since(): Date | null {
    return this.heldSince;
  }

  /**
   * Try to acquire the writer lock. Returns false when another process
   * holds it — the caller idles (or retries later); never throws for a
   * taken lock.
   */
  async acquire(): Promise<boolean> {
    if (this.held) return true;
    const client = new pg.Client({ connectionString: config.db.url(), keepAlive: true });
    // Attach loss handlers before connecting: an `error` event with no
    // listener throws, and a clean server-side disconnect emits `end`.
    // The identity check inside handleConnectionLost ignores events until
    // this client is the held one (i.e. ignores events during acquire and
    // during an intentional release, which clears `client` first).
    client.on('error', (err: Error) => this.handleConnectionLost(client, err));
    client.on('end', () => this.handleConnectionLost(client, new Error('writer lock connection ended')));
    try {
      await client.connect();
      const res = await client.query<{ ok: boolean }>('SELECT pg_try_advisory_lock($1) AS ok', [PROCESS_LOCK_KEY]);
      if (!res.rows[0]?.ok) {
        await client.end();
        return false;
      }
      this.client = client;
      this.heldSince = new Date();
      return true;
    } catch (e: unknown) {
      try {
        await client.end();
      } catch {
        // connection already gone — the acquire error is the real failure
      }
      throw e;
    }
  }

  /**
   * Re-verify the lock is still held, on the lock's own connection, before
   * time-driven work starts. A cheap `pg_locks` probe: false when not held,
   * when the connection is dead (query rejects — covers a half-open socket
   * the `end` handler has not seen yet), or when this session no longer
   * holds the granted advisory lock. Any failure clears the held state,
   * logs loudly, and fires `onLost` exactly once.
   */
  async verifyHeld(): Promise<boolean> {
    const client = this.client;
    if (!client) return false;
    try {
      const res = await client.query<{ held: boolean }>(
        `SELECT EXISTS(
           SELECT 1 FROM pg_locks
           WHERE locktype = 'advisory' AND classid = 0 AND objid = $1 AND granted AND pid = pg_backend_pid()
         ) AS held`,
        [PROCESS_LOCK_KEY]
      );
      if (res.rows[0]?.held) return true;
      this.handleConnectionLost(client, new Error('writer advisory lock no longer held by this session'));
      return false;
    } catch (e: unknown) {
      this.handleConnectionLost(client, e);
      return false;
    }
  }

  /**
   * Connection-loss path (`error`/`end` event, or a failed verify): clear
   * the held state, log loudly, notify the owner (the worker stops the
   * poller), and best-effort close the dead client. Idempotent per held
   * client — a second signal from the same connection is ignored because
   * `this.client` no longer points at it. Also the reason an intentional
   * {@link ProcessLock.release} (which nulls `client` first) never fires
   * `onLost`.
   */
  private handleConnectionLost(client: pg.Client, error: unknown): void {
    if (this.client !== client) return;
    this.client = null;
    this.heldSince = null;
    logger.error(
      { err: error instanceof Error ? error : new Error(String(error)) },
      'writer lock connection lost — lock released server-side; stopping time-driven work until re-acquired'
    );
    try {
      this.options.onLost?.(error);
    } catch (e: unknown) {
      logger.error({ err: e }, 'writer lock onLost handler failed');
    }
    void client.end().catch(() => {
      // connection already gone — the loss above is the real failure
    });
  }

  /** Release the lock and close the dedicated connection (shutdown path). */
  async release(): Promise<void> {
    const client = this.client;
    this.client = null;
    this.heldSince = null;
    if (!client) return;
    try {
      await client.query('SELECT pg_advisory_unlock($1)', [PROCESS_LOCK_KEY]);
    } finally {
      await client.end();
    }
  }
}
