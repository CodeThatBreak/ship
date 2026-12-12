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

/** The provider discriminator (the `sandboxes.provider` column). */
export const SANDBOX_PROVIDER = {
  DOCKER: 'docker',
} as const;
