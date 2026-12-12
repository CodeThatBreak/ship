import 'server-only';

/** The sandbox row status vocabulary — mirrors the Prisma SandboxStatus enum. */
export const SANDBOX_STATUS = {
  PROVISIONING: 'provisioning',
  RUNNING: 'running',
  DESTROYING: 'destroying',
  DONE: 'done',
  FAILED: 'failed',
} as const;
export type SandboxStatusValue = (typeof SANDBOX_STATUS)[keyof typeof SANDBOX_STATUS];

/**
 * The provisioning phase vocabulary — the `sandboxes.phase` column (a TEXT
 * column, deliberately NOT a Postgres enum: the vocabulary is authored once
 * here and Zod-validated at the row boundary, so refining it needs no
 * migration ceremony). One phase = one measurable provisioning step, in
 * execution order: pull (image), install (deps — a one-shot container of its
 * own), create (the app container), start (app boot until healthy).
 */
export const SANDBOX_PHASE = {
  PULL: 'pull',
  INSTALL: 'install',
  CREATE: 'create',
  START: 'start',
} as const;
export type SandboxPhaseValue = (typeof SANDBOX_PHASE)[keyof typeof SANDBOX_PHASE];
export const SANDBOX_PHASES: readonly SandboxPhaseValue[] = Object.values(SANDBOX_PHASE);

/** The provider discriminator (the `sandboxes.provider` column). */
export const SANDBOX_PROVIDER = {
  DOCKER: 'docker',
} as const;
