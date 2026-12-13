import 'server-only';

import { SANDBOX_STATUSES, upperKeyedStatus } from '../../../../db/constants/rowStatuses';

/** Sandbox row status — derived from `SANDBOX_STATUSES` (rowStatuses — PG
 *  `sandbox_status` enum; T36). */
export const SANDBOX_STATUS = upperKeyedStatus(SANDBOX_STATUSES);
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

/**
 * Ownership keys stamped into the `sandboxes.spec` JSONB (T11 — no
 * `attempt_id` column exists; AGENTS.md requires asking before a schema
 * change, so ownership rides the existing JSON column): `attemptId` is the
 * claiming run's attempt token, `preview` marks a deploy-to-inspect row no
 * run owns. A run adopting a preview row re-stamps both keys (the preview
 * marker is deleted, the adopter's attempt written) — destroy paths are
 * conditional on this stamp, so a superseded run can never tear down its
 * successor's sandbox.
 */
export const SANDBOX_OWNER_KEY = {
  ATTEMPT_ID: 'attemptId',
  PREVIEW: 'preview',
} as const;

/** The provider discriminator (the `sandboxes.provider` column). */
export const SANDBOX_PROVIDER = {
  DOCKER: 'docker',
} as const;
