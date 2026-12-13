/**
 * Client-safe mirror of the sandbox runtime's status vocabulary
 * (`SandboxStatus` enum + SANDBOX_STATUS) — the deployment card's and logs
 * section's status chips key off this, never off raw strings.
 */
export const SANDBOX_STATUS = {
  PROVISIONING: 'provisioning',
  RUNNING: 'running',
  DESTROYING: 'destroying',
  DONE: 'done',
  FAILED: 'failed',
} as const;
export type SandboxStatusValue = (typeof SANDBOX_STATUS)[keyof typeof SANDBOX_STATUS];

/** Chip tone per status — unlisted statuses render muted. */
export const SANDBOX_STATUS_VARIANT: Record<SandboxStatusValue, string> = {
  [SANDBOX_STATUS.PROVISIONING]: 'bg-info/10 text-info',
  [SANDBOX_STATUS.RUNNING]: 'bg-success/10 text-success',
  [SANDBOX_STATUS.DESTROYING]: 'bg-warning/10 text-warning',
  [SANDBOX_STATUS.DONE]: 'bg-muted text-muted-foreground',
  [SANDBOX_STATUS.FAILED]: 'bg-destructive/10 text-destructive',
};

/** Client-safe mirror of the runtime's SANDBOX_HEALTH_POLL_MS (sandboxLimits)
 *  — copy only, the engine module is server-only. The health-check activity
 *  row shows it so the wait reads as an active probe, not a hang. */
export const SANDBOX_HEALTH_POLL_SECONDS = 2;

/** Client-safe mirror of SANDBOX_HEALTH_TIMEOUT_MS_DEFAULT — the
 *  `health_timeout_ms` schema default. The countdown uses it when the node's
 *  config snapshot omits the key (the engine resolves the same default). */
export const SANDBOX_HEALTH_TIMEOUT_MS_DEFAULT = 120_000;

/** Client-safe mirrors of the container resource limits the engine allocates
 *  (`SANDBOX_CPUS_DEFAULT` / `SANDBOX_MEMORY_MB_DEFAULT` in sandboxLimits) —
 *  shown on the deployment card before a sandbox row exists (after deploy
 *  the row's spec snapshot is the truth). */
export const SANDBOX_CPUS_DEFAULT = 2;
export const SANDBOX_MEMORY_MB_DEFAULT = 2048;

/** `docker logs` tail lines the snapshot poll requests. */
export const SANDBOX_LOGS_TAIL = 500;

/** Snapshot poll interval while the panel is mounted (see useSandboxSnapshot). */
export const SANDBOX_SNAPSHOT_POLL_MS = 3000;
