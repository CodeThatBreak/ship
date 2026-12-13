/**
 * Client-safe mirror of the verify node's vocabulary (§2.7): the engine's
 * closed values (`lib/engine/nodes/kinds/verify/`) the panel compares against,
 * without importing server-only modules. The wire values are free strings —
 * this is the UI's closed vocabulary for them.
 */

/** How the verdict is produced (the VerifyDefSchema's `verify_mode`). */
export const VERIFY_MODE = {
  COMMAND: 'command',
  AGENT: 'agent',
} as const;
export type VerifyMode = (typeof VERIFY_MODE)[keyof typeof VERIFY_MODE];

/** The durable artifact kinds the verify run persists (verifyVocabulary). */
export const VERIFY_ARTIFACT_KIND = {
  /** artifact meta = the run's progress { phase, deadlineAt, fixes } */
  PROGRESS: 'verify_progress',
  /** artifact content = the report (command mode) / verdict envelope (agent mode) */
  REPORT: 'verify_report',
} as const;

/** The run progress' phase values (VerifyProgressSchema) — the engine persists
 *  the fix loop's sub-states (`fixing` before a fix run, `health` during the
 *  restart + health wait after it), so the step tracker reads the phase
 *  directly instead of inferring it from event ordering. */
export const VERIFY_PHASE = {
  PROVISIONING: 'provisioning',
  VERIFYING: 'verifying',
  /** a fix run is in flight (persisted before it, beside the spent budget) */
  FIXING: 'fixing',
  /** the container is restarting + re-running its health wait after a fix run */
  HEALTH: 'health',
} as const;

/** The step tracker's stages — the UI's view of one verify run. */
export const VERIFY_STEP = {
  WORKTREE: 'worktree',
  PROVISIONING: 'provisioning',
  HEALTH: 'health',
  VERIFYING: 'verifying',
  FIX: 'fix',
  TEARDOWN: 'teardown',
} as const;
export type VerifyStepId = (typeof VERIFY_STEP)[keyof typeof VERIFY_STEP];

export const VERIFY_STEP_LABEL: Record<VerifyStepId, string> = {
  [VERIFY_STEP.WORKTREE]: 'Worktree setup',
  [VERIFY_STEP.PROVISIONING]: 'Sandbox up',
  [VERIFY_STEP.HEALTH]: 'Health check',
  [VERIFY_STEP.VERIFYING]: 'Verifying',
  [VERIFY_STEP.FIX]: 'Fix loop',
  [VERIFY_STEP.TEARDOWN]: 'Teardown',
};

/** The sandbox bring-up's sub-phases (the engine's SandboxPhase — the
 *  `sandbox.*_started` codes the phase tracker stamps). */
export const SANDBOX_PHASE = {
  PULL: 'pull',
  INSTALL: 'install',
  CREATE: 'create',
  START: 'start',
} as const;
export type SandboxPhase = (typeof SANDBOX_PHASE)[keyof typeof SANDBOX_PHASE];

/** The sub-phase rows' display copy (the tracker's own labels). */
export const SANDBOX_PHASE_LABEL: Record<SandboxPhase, string> = {
  [SANDBOX_PHASE.PULL]: 'Pulling image',
  [SANDBOX_PHASE.INSTALL]: 'Installing dependencies',
  [SANDBOX_PHASE.CREATE]: 'Creating container',
  [SANDBOX_PHASE.START]: 'Starting app',
};

/** The agent verdict's finding severities (VerifyAgentVerdictSchema). */
export const VERIFY_SEVERITY = {
  BLOCKER: 'blocker',
  MAJOR: 'major',
  MINOR: 'minor',
  NOTE: 'note',
} as const;
export type VerifySeverity = (typeof VERIFY_SEVERITY)[keyof typeof VERIFY_SEVERITY];

/** Badge tone per severity — unlisted severities render muted. */
export const VERIFY_SEVERITY_VARIANT: Record<VerifySeverity, string> = {
  [VERIFY_SEVERITY.BLOCKER]: 'bg-destructive/10 text-destructive',
  [VERIFY_SEVERITY.MAJOR]: 'bg-warning/10 text-warning',
  [VERIFY_SEVERITY.MINOR]: 'bg-info/10 text-info',
  [VERIFY_SEVERITY.NOTE]: 'bg-muted text-muted-foreground',
};
