/**
 * The DevFlow worker process — the home of ALL time-driven engine work
 * (engine overhaul step 03; decisions Q9/Q10). The web process is pure
 * request/response (user actions claim synchronously in-request through the
 * same DB-fenced paths); this process owns:
 *
 *  - the FlowPoller tick — durable wait fires (`nodes.wait_until`), the
 *    template-schedule sweep, the job sweep (webhook deliveries, schedule
 *    fires), and per-MR pipeline/comment polling
 *  - the Reconciler v2 pass over every active flow
 *  - the ProcessLock (a Postgres advisory lock on a dedicated connection)
 *    that makes single-writer code instead of a runbook line
 *
 * Run it alongside the web process: `npm run worker` (two terminals in dev —
 * see README). Idempotent: a second worker fails to acquire the lock, logs
 * once, and idles — retrying periodically, so a dead holder is replaced.
 * Liveness and writer state are visible at the web process's `/api/health`.
 */
import { loadEnvConfig } from '@next/env';
import path from 'node:path';

// load `.env` exactly like the Next dev/start wrappers do (DATABASE_URL,
// GITLAB_WEBHOOK_SECRET, …) before anything reads the environment.
//
// ENTRY ORDER IS LOAD-BEARING: the `@/lib/*` imports in `main` below MUST
// stay dynamic (`await import(...)`), never static. Static imports are
// evaluated before this statement runs, and evaluating the module graph
// constructs the `db` singleton (`lib/db/app`) whose `AtRestCipher`
// captures `masterKeyBytes()` from `process.env` at construction time —
// before `.env` loads that is the fallback derived key, so every sealed
// secret (Cursor key, integration tokens, flow secrets) fails GCM
// authentication in the worker while the web process reads them fine.
loadEnvConfig(path.resolve(import.meta.dirname, '..'), false);

/** How often an idled worker retries acquisition (dead-holder failover). */
const LOCK_RETRY_MS = 60_000;

/** The poller tick — same cadence the old in-web poller ran at. */
const TICK_MS = 30_000;

const main = async (): Promise<void> => {
  const [{ config }, { prisma }, { ProcessLock }, { FlowPoller }, { moduleLogger }] = await Promise.all([
    import('@/lib/config'),
    import('@/lib/db/prismaClient'),
    import('@/lib/engine/runtime/locks/processLock'),
    import('@/lib/engine/runtime/flowPoller'),
    // dynamic like every `@/lib/*` import (see the ENTRY ORDER note above): the
    // logger reads LOG_LEVEL from the environment at construction, so it must
    // be built after `loadEnvConfig` has run
    import('@/lib/logging/logger'),
  ]);
  const logger = moduleLogger('devflow-worker');

  let poller: InstanceType<typeof FlowPoller> | null = null;
  // onLost (T02): the lock connection died / the lock is gone — stop the
  // poller so no further ticks run blindly. The retry interval below
  // re-acquires (startPolling restarts the stopped poller) once the lock
  // is free again. Fire-and-forget: stop() sets its flags synchronously,
  // so no new tick can start after this returns.
  const lock = new ProcessLock({
    onLost: () => {
      void poller?.stop();
    },
  });
  let lockRetry: ReturnType<typeof setInterval> | null = null;
  let shuttingDown = false;

  const startPolling = (): void => {
    if (!poller) poller = new FlowPoller(lock);
    poller.start(TICK_MS);
  };

  const tryAcquire = async (): Promise<void> => {
    if (lock.held) return;
    try {
      if (await lock.acquire()) {
        logger.info('writer lock acquired — poller/reconciler/job sweeps running');
        startPolling();
      } else {
        logger.warn(
          'another process holds the writer lock — idling ' +
            `(retrying in ${LOCK_RETRY_MS / 1000}s; see /api/health)`
        );
      }
    } catch (e: unknown) {
      logger.error({ err: e }, 'lock acquisition failed');
    }
  };

  const shutdown = async (code = 0): Promise<void> => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info(`shutting down (exit ${code}) — releasing the writer lock`);
    // Stop the poller and DRAIN the in-flight tick before releasing the
    // lock (T02): the lock must not pass to a successor worker while this
    // process is still mid-tick writing engine state.
    if (lockRetry) {
      clearInterval(lockRetry);
      lockRetry = null;
    }
    await poller?.stop();
    await lock.release().catch(() => {});
    await prisma.$disconnect().catch(() => {});
    process.exit(code);
  };

  // Process-exit policy (explicit):
  //  - unhandled rejection: LOG AND SURVIVE. A transient DB/agent error in a
  //    fire-and-forget task must not take down every in-flight stage (Node 22
  //    terminates on unhandled rejections by default).
  //  - uncaught exception: the process state is undefined after one, so stop
  //    the poller and exit non-zero instead of writing engine state broken.
  process.on('unhandledRejection', (reason: unknown) => {
    logger.error({ err: reason }, 'unhandled rejection (continuing)');
  });
  process.on('uncaughtException', (error: Error) => {
    logger.error({ err: error }, 'uncaught exception (exiting)');
    if (shuttingDown) {
      process.exit(1);
      return;
    }
    void shutdown(1);
  });

  process.on('SIGINT', () => void shutdown());
  process.on('SIGTERM', () => void shutdown());

  config.gitlab.logStartupWarnings();
  await tryAcquire();
  // an idled worker retries acquisition periodically — a dead holder is
  // replaced without operator action (and this interval keeps the process alive)
  lockRetry = setInterval(() => void tryAcquire(), LOCK_RETRY_MS);
};

main().catch(async (e: unknown) => {
  // the env is loaded at module top (before `main` is invoked), so importing
  // the logger here is safe even on the failure path
  const { logger } = await import('@/lib/logging/logger');
  logger.error({ err: e }, 'fatal startup error');
  process.exit(1);
});
