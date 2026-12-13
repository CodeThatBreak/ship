import 'server-only';

import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { moduleLogger } from './logging/logger';
import {
  DEFAULT_AGENT_CLOUD_PROBE_TIMEOUT_MS,
  DEFAULT_AGENT_CLOUD_RUN_TIMEOUT_MS,
  DEFAULT_AGENT_CLOUD_STREAM_IDLE_TIMEOUT_MS,
  DEFAULT_AGENT_LOCAL_START_TIMEOUT_MS,
} from './integrations/constants/agentRunDeadlines';

/** Repository root (parent of `lib/`), stable regardless of `process.cwd()`. */
const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const logger = moduleLogger('devflow');

/**
 * Application configuration, sourced from environment variables.
 *
 * Integration credentials (GitLab / Jira / Cursor) are managed from
 * Settings → Integrations and stored in the DB — the environment only
 * carries infrastructure config (db / workspace), GitLab webhook auth env
 * (`GITLAB_WEBHOOK_SECRET`, optional `GITLAB_WEBHOOK_ALLOW_UNSIGNED`), and
 * `DEVFLOW_SECRETS_KEY` (32-byte base64url master key for at-rest encryption).
 * Values are read lazily via methods so tests and long-running processes always
 * see the current environment.
 */

class SecretsConfig {
  /**
   * 32-byte AES key. Set `DEVFLOW_SECRETS_KEY` (base64url) in production.
   * In non-production, a deterministic dev key is derived from the DB URL.
   */
  masterKeyBytes(): Buffer {
    const fromEnv = AppConfig.env('DEVFLOW_SECRETS_KEY');
    if (fromEnv) {
      const decoded = Buffer.from(fromEnv, 'base64url');
      if (decoded.length === 32) return decoded;
      throw new Error('DEVFLOW_SECRETS_KEY must decode to exactly 32 bytes (base64url)');
    }
    if (process.env.NODE_ENV === 'production') {
      if (process.env.NEXT_PHASE === 'phase-production-build') {
        return crypto.scryptSync('devflow-next-build', 'devflow-at-rest', 32);
      }
      throw new Error('DEVFLOW_SECRETS_KEY is required in production');
    }
    const dbUrl = new DatabaseConfig().url();
    return crypto.scryptSync(`devflow-dev:${dbUrl}`, 'devflow-at-rest', 32);
  }
}

class CursorConfig {
  readonly baseUrl = 'https://api.cursor.com';
}

/**
 * Agent-run deadlines (T27): env knobs over the defaults in
 * `lib/integrations/constants/agentRunDeadlines.ts`. Invalid values fall
 * back to the default rather than disabling the deadline.
 */
class AgentRunConfig {
  /** Cloud stream idle timeout — no SDK message for this long = stalled. */
  cloudStreamIdleTimeoutMs(): number {
    return AgentRunConfig.positiveMs(
      'AGENT_CLOUD_STREAM_IDLE_TIMEOUT_MS',
      DEFAULT_AGENT_CLOUD_STREAM_IDLE_TIMEOUT_MS
    );
  }

  /** Cloud stream absolute wall-clock cap (trickle backstop). */
  cloudRunTimeoutMs(): number {
    return AgentRunConfig.positiveMs('AGENT_CLOUD_RUN_TIMEOUT_MS', DEFAULT_AGENT_CLOUD_RUN_TIMEOUT_MS);
  }

  /** Run-probe timeout (`getRun`/`inspectLocalRun`/re-attach fetch + wait). */
  cloudProbeTimeoutMs(): number {
    return AgentRunConfig.positiveMs('AGENT_CLOUD_PROBE_TIMEOUT_MS', DEFAULT_AGENT_CLOUD_PROBE_TIMEOUT_MS);
  }

  /** Local agent-host `started` handshake deadline. */
  localStartTimeoutMs(): number {
    return AgentRunConfig.positiveMs('AGENT_LOCAL_START_TIMEOUT_MS', DEFAULT_AGENT_LOCAL_START_TIMEOUT_MS);
  }

  private static positiveMs(name: string, fallback: number): number {
    const raw = AppConfig.env(name);
    if (!raw) return fallback;
    const parsed = Number(raw);
    return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : fallback;
  }
}

let gitLabWebhookStartupWarned = false;

class GitLabConfig {
  /** Shared secret GitLab sends as `X-Gitlab-Token` on `/api/webhooks/gitlab`. */
  webhookSecret(): string {
    return AppConfig.env('GITLAB_WEBHOOK_SECRET');
  }

  /** Local-dev opt-in when `GITLAB_WEBHOOK_SECRET` is unset (deny by default). */
  webhookAllowUnsigned(): boolean {
    return AppConfig.env('GITLAB_WEBHOOK_ALLOW_UNSIGNED') === '1';
  }

  /** Log once when GitLab webhook auth is misconfigured or explicitly relaxed. */
  logStartupWarnings(): void {
    if (gitLabWebhookStartupWarned) return;
    gitLabWebhookStartupWarned = true;
    const secret = this.webhookSecret();
    const allowUnsigned = this.webhookAllowUnsigned();
    if (!secret && !allowUnsigned) {
      logger.warn(
        'GITLAB_WEBHOOK_SECRET is unset — POST /api/webhooks/gitlab is rejected. ' +
          'Set GITLAB_WEBHOOK_SECRET or GITLAB_WEBHOOK_ALLOW_UNSIGNED=1 for unsigned local dev.'
      );
    }
    if (allowUnsigned) {
      logger.warn('GITLAB_WEBHOOK_ALLOW_UNSIGNED=1 — accepting unsigned GitLab webhook deliveries.');
    }
  }
}

class DatabaseConfig {
  /** Demo/dev database — the default (and only sanctioned) target for seed scripts. */
  demoUrl(): string {
    return AppConfig.env('DATABASE_URL', 'postgresql://devflow:devflow@localhost:5432/devflow');
  }

  /**
   * Application database URL. In production (`next start`) this defaults to a
   * dedicated database so seeded demo data can never leak into production;
   * DATABASE_URL overrides in every environment.
   */
  url(): string {
    if (!AppConfig.env('DATABASE_URL') && process.env.NODE_ENV === 'production') {
      return 'postgresql://devflow:devflow@localhost:5432/devflow_prod';
    }
    return this.demoUrl();
  }

  /**
   * Test database URL (vitest globalSetup). TEST_DATABASE_URL overrides;
   * defaults to the dockerized `devflow_test` database.
   */
  testUrl(): string {
    return AppConfig.env('TEST_DATABASE_URL', 'postgresql://devflow:devflow@localhost:5432/devflow_test');
  }

  /**
   * The database name portion of the demo URL — seed scripts refuse to run
   * against anything else (AGENTS.md §1).
   */
  demoDatabaseName(): string {
    return new URL(this.demoUrl()).pathname.replace(/^\//, '');
  }
}

class WorkspaceConfig {
  dir(): string {
    // expand a leading `~` — path.resolve would otherwise treat it as a
    // literal directory name (e.g. `.env`'s `WORKSPACE_DIR=~/…` would put
    // worktrees inside the repo tree, where setup correctly refuses them)
    const raw = AppConfig.env('WORKSPACE_DIR', './workspaces');
    const expanded = raw.startsWith('~') ? path.join(process.env.HOME ?? '', raw.slice(1)) : raw;
    return path.resolve(AppConfig.root, expanded);
  }
}

export class AppConfig {
  private static readonly rootDir = REPO_ROOT;

  static get root(): string {
    return AppConfig.rootDir;
  }

  static env(name: string, fallback = ''): string {
    return (process.env[name] ?? fallback).trim();
  }

  readonly cursor = new CursorConfig();
  readonly agentRuns = new AgentRunConfig();
  readonly gitlab = new GitLabConfig();
  readonly db = new DatabaseConfig();
  readonly workspace = new WorkspaceConfig();
  readonly secrets = new SecretsConfig();

  /**
   * The public base URL agents reach this server on (step 08, `SERVER_PUBLIC_URL`).
   * Cloud agents cannot reach `localhost`, so the agent-tools feature only
   * advertises its tools when this is set — unset means the tools block is
   * omitted and behavior is exactly the pre-step-08 fence path.
   */
  serverPublicUrl(): string {
    return AppConfig.env('SERVER_PUBLIC_URL');
  }

  /**
   * Last-resort default agent model (the `DEFAULT_MODEL` env var).
   * Vendor-neutral: applies to whichever harness executes the run; per-run
   * selection and the `default_model` setting override it.
   */
  defaultModel(): string {
    return AppConfig.env('DEFAULT_MODEL');
  }
}

/** Shared application configuration. */
export const config = new AppConfig();
