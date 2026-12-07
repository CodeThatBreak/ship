import type { FlowData } from '@/types/flow';

export type PullRequestLink = {
  url: string;
  title: string;
  label: string;
};

export type FlowHeaderProps = {
  flow: FlowData;
  onStopRun: () => void;
  stopPending: boolean;
};

export type FlowHeaderTaskIdentityProps = Pick<FlowHeaderProps, 'flow'>;

export type FlowHeaderStatusBadgeProps = {
  status: FlowData['status'];
};

export type FlowHeaderRunActionsProps = Pick<FlowHeaderProps, 'flow' | 'onStopRun' | 'stopPending'>;

export type FlowHeaderRunMetadataProps = Pick<FlowHeaderProps, 'flow'>;

export type FlowHeaderPullRequestProps = Pick<FlowHeaderProps, 'flow'>;

export type FlowRunStatsProps = Pick<FlowHeaderProps, 'flow'>;
