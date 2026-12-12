/**
 * Client-safe mirror of the sandbox runtime's status vocabulary
 * (`SandboxStatus` enum + SANDBOX_STATUS) — the log drawer's status chip and
 * empty-state copy key off this, never off raw strings.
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
