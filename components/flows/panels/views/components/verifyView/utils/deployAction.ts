/** Preview-deploy availability: Deploy is a PREVIEW (sandbox up to inspect,
 *  node status/verdict untouched) — available whenever no run owns the
 *  sandbox; the engine typed-skips a pre-join preview. `previewLive` = a
 *  preview (or run) sandbox is provisioning/running beside a non-running
 *  node: the card's Stop-preview affordance owns it then. */
import { FLOW_STATUS } from '@/constants/flow';
import {
  DEPLOY_HINT_PENDING,
  DEPLOY_HINT_RECORDED,
  DEPLOY_LABEL,
} from '../constants/deployment';
import type { DeployAction } from '../types/deployment';
import { isLiveSandboxStatus } from './sandboxStatus';

export const previewLiveOf = (args: {
  running: boolean;
  waiting: boolean;
  sandboxStatus: string | null;
}): boolean => {
  if (args.running) return false;
  if (args.waiting) return false;
  return isLiveSandboxStatus(args.sandboxStatus);
};

export const deployActionOf = (args: {
  previewLive: boolean;
  running: boolean;
  waiting: boolean;
  status: string;
  pending: boolean;
}): DeployAction | null => {
  if (args.previewLive) return null;
  if (args.running) return null;
  if (args.waiting) return null;
  if (args.status === FLOW_STATUS.SKIPPED) return null;
  if (args.pending) return { label: DEPLOY_LABEL, hint: DEPLOY_HINT_PENDING };
  return { label: DEPLOY_LABEL, hint: DEPLOY_HINT_RECORDED };
};
