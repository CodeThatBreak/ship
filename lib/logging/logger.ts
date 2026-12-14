import 'server-only';

import { createRequire } from 'node:module';
import pino from 'pino';

/**
 * The backend logger (pino).
 *
 * Boot-level infrastructure: this module is intentionally self-contained and
 * reads the environment directly instead of through `lib/config.ts` —
 * `config.ts` itself logs startup warnings (GitLab webhook auth), so a
 * logger→config import would be an ESM initialization cycle. This is the one
 * sanctioned direct-env read outside config; everything else must go through
 * `AppConfig`.
 *
 * - `LOG_LEVEL` overrides the level in every environment.
 * - Defaults: `debug` in dev/worker, `info` in production, `warn` under
 *   vitest (test output stays clean without hiding failure diagnostics).
 * - pino-pretty (dev dependency) renders human-readable lines whenever stdout
 *   is a terminal — dev, the tsx worker, and a production build run locally
 *   (`npm start` spawns Next with `stdio: 'inherit'`). Resolved lazily via
 *   `createRequire` so an install without dev deps never needs it, and so
 *   bundlers never trace it.
 * - Piped or collected stdout (Docker, systemd, CI) and vitest always emit
 *   newline-delimited JSON to stdout.
 */

/** The pino logger type — services accept this for constructor injection. */
export type Logger = pino.Logger;

/** The env key for the level override. */
const LOG_LEVEL_ENV = 'LOG_LEVEL';

/** Default level per environment; anything else (dev, worker via tsx) is debug. */
const DEFAULT_LEVELS: Record<string, string> = {
  production: 'info',
  test: 'warn',
};

const levelFromEnv = (): string => {
  const override = (process.env[LOG_LEVEL_ENV] ?? '').trim();
  return override || DEFAULT_LEVELS[process.env.NODE_ENV ?? ''] || 'debug';
};

/**
 * The pretty renderer target for interactive runs (stdout attached to a
 * terminal), or null when it must not be used (piped/collected stdout as in
 * Docker, systemd and CI, vitest, or pino-pretty not installed).
 */
const prettyTarget = (): string | null => {
  if (process.env.NODE_ENV === 'test' || !process.stdout.isTTY) return null;
  try {
    createRequire(import.meta.url).resolve('pino-pretty');
    return 'pino-pretty';
  } catch {
    return null;
  }
};

const target = prettyTarget();

/** The shared root logger. Stateless (stdout-only), so one per module graph is safe. */
export const logger = pino({
  level: levelFromEnv(),
  ...(target
    ? {
        transport: {
          target,
          options: { colorize: true, translateTime: 'SYS:HH:MM:ss.l', ignore: 'pid,hostname' },
        },
      }
    : {}),
});

/**
 * A child logger bound to a module name — one per logging site, replacing the
 * former ad-hoc `[prefix]` tags (`moduleLogger('bg-runner')`).
 */
export const moduleLogger = (name: string): Logger => logger.child({ module: name });
