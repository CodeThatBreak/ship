import { FLOW_STATUS, type FlowStatus } from '@/constants/flow';
import { RUN_MODE, type RunMode } from '@/constants/execution';

export const RUN_MODE_LABEL: Readonly<Record<string, string>> = {
  [RUN_MODE.LOCAL]: 'Local run',
  [RUN_MODE.CLOUD]: 'Cloud run',
  [RUN_MODE.DRY_RUN]: 'Dry run',
} satisfies Record<RunMode, string>;

export const RUN_STATUS_LABEL: Readonly<Record<string, string>> = {
  [FLOW_STATUS.ACTIVE]: 'active',
  [FLOW_STATUS.PENDING]: 'not started',
  [FLOW_STATUS.RUNNING]: 'running',
  [FLOW_STATUS.AWAITING_APPROVAL]: 'awaiting approval',
  [FLOW_STATUS.APPROVED]: 'approved',
  [FLOW_STATUS.DONE]: 'done',
  [FLOW_STATUS.FAILED]: 'failed',
  [FLOW_STATUS.WAITING]: 'waiting',
  [FLOW_STATUS.SKIPPED]: 'skipped',
  [FLOW_STATUS.BUILDING]: 'building',
} satisfies Record<FlowStatus, string>;
