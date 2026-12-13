import { SANDBOX_STATUS } from '../constants/sandbox';

/** True while the container exists and is coming up / answering. */
export const isLiveSandboxStatus = (status: string | null): boolean => {
  if (status === SANDBOX_STATUS.PROVISIONING) return true;
  return status === SANDBOX_STATUS.RUNNING;
};
