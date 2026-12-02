import { Cloud, FlaskConical, Folder, type LucideIcon } from 'lucide-react';
import { FLOW_STATUS, type FlowStatus } from '@/constants/flow';
import { RUN_MODE, type RunMode } from '@/constants/execution';

export const FLOW_HEADER_STATUS_TONE_CLASS = {
  INFO: 'border-info/20 bg-info/10 text-info',
  MUTED: 'border-border bg-muted/40 text-muted-foreground',
  WARNING: 'border-warning/20 bg-warning/10 text-warning',
  SUCCESS: 'border-success/20 bg-success/10 text-success',
  DESTRUCTIVE: 'border-destructive/20 bg-destructive/10 text-destructive',
} as const;

export const FLOW_STATUS_BADGE_CLASS: Readonly<Record<string, string>> = {
  [FLOW_STATUS.ACTIVE]: FLOW_HEADER_STATUS_TONE_CLASS.INFO,
  [FLOW_STATUS.PENDING]: FLOW_HEADER_STATUS_TONE_CLASS.MUTED,
  [FLOW_STATUS.RUNNING]: FLOW_HEADER_STATUS_TONE_CLASS.INFO,
  [FLOW_STATUS.BUILDING]: FLOW_HEADER_STATUS_TONE_CLASS.INFO,
  [FLOW_STATUS.WAITING]: FLOW_HEADER_STATUS_TONE_CLASS.WARNING,
  [FLOW_STATUS.AWAITING_APPROVAL]: FLOW_HEADER_STATUS_TONE_CLASS.WARNING,
  [FLOW_STATUS.APPROVED]: FLOW_HEADER_STATUS_TONE_CLASS.SUCCESS,
  [FLOW_STATUS.DONE]: FLOW_HEADER_STATUS_TONE_CLASS.SUCCESS,
  [FLOW_STATUS.FAILED]: FLOW_HEADER_STATUS_TONE_CLASS.DESTRUCTIVE,
  [FLOW_STATUS.SKIPPED]: FLOW_HEADER_STATUS_TONE_CLASS.MUTED,
} satisfies Record<FlowStatus, string>;

export const DEFAULT_FLOW_STATUS_BADGE_CLASS = FLOW_HEADER_STATUS_TONE_CLASS.MUTED;

export const RUN_MODE_ICON: Readonly<Record<string, LucideIcon>> = {
  [RUN_MODE.CLOUD]: Cloud,
  [RUN_MODE.LOCAL]: Folder,
  [RUN_MODE.DRY_RUN]: FlaskConical,
} satisfies Record<RunMode, LucideIcon>;

export const FLOW_HEADER_LIVE_STATUSES = [
  FLOW_STATUS.ACTIVE,
  FLOW_STATUS.RUNNING,
  FLOW_STATUS.BUILDING,
] as const satisfies readonly FlowStatus[];

export const FLOW_HEADER_RUN_SUFFIX_PATTERN = / run$/;
export const FLOW_HEADER_STATUS_SEPARATOR = '_';

export const FLOW_HEADER_CLASSES = {
  TASK_KEY: 'shrink-0 font-mono text-[11px] font-semibold tracking-[0.01em] text-info',
  TASK_KEY_LINK:
    'rounded-sm underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40',
  TASK_STATUS_BADGE:
    'hidden h-5 max-w-40 shrink-0 gap-1.5 rounded-full px-2 text-[10.5px] font-medium sm:inline-flex',
  FLOW_STATUS_BADGE: 'h-7 max-w-36 shrink-0 gap-2 rounded-full px-3 text-xs font-medium sm:max-w-none',
  STATUS_DOT: 'size-1.5 shrink-0 rounded-full bg-current',
  STATUS_DOT_LIVE: 'motion-safe:animate-pulse',
  METADATA_SEPARATOR: 'hidden h-8 w-px shrink-0 bg-border lg:block',
  NOTIFICATION_BELL:
    'size-8 text-muted-foreground hover:bg-muted/60 hover:text-foreground aria-pressed:text-foreground',
} as const;

export const FLOW_HEADER_TEXT = {
  FLOW_NAVIGATION: 'Flow navigation',
  BACK_TO_TASKS: 'Back to tasks',
  STOP_ACTIVE_RUN: 'Stop active run',
  OPEN_FIGMA: 'Open Figma',
  ENVIRONMENT: 'Environment',
  ACTIVE_RUN: 'Active run',
  OPEN_PULL_REQUEST: 'Open pull request',
  OPEN_PR: 'Open PR',
  openTaskInProvider: (taskKey: string) => `Open ${taskKey} in task provider`,
  ticketStatus: (status: string) => `Ticket status: ${status}`,
  flowStatus: (status: string) => `Flow status: ${status}`,
  openPullRequestWithIid: (iid: number) => `Open pull request #${iid}`,
  mergeRequestWithIid: (iid: number) => `MR #${iid}`,
} as const;
