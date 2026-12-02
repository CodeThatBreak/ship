import { FLOW_STATUS, type FlowStatus } from '@/constants/flow';

/**
 * Node run outcomes worth a desktop alert: a step that completed its work or
 * died trying. Running, waiting and awaiting-approval nodes have not finished
 * anything — they are still someone's turn, so they never alert.
 */
export const NOTIFIABLE_NODE_STATUSES = [
  FLOW_STATUS.DONE,
  FLOW_STATUS.FAILED,
] as const satisfies readonly FlowStatus[];

export type NotifiableNodeStatus = (typeof NOTIFIABLE_NODE_STATUSES)[number];

/** localStorage key holding the user's desktop-alert preference. */
export const NODE_NOTIFICATION_PREFERENCE_KEY = 'devflow.node-notifications';

/** Stored values for that key (`on` / `off`, never raw JSON). */
export const NODE_NOTIFICATION_PREFERENCE_VALUE = {
  ON: 'on',
  OFF: 'off',
} as const;

/** Alerts are opted in by default; the browser still has to grant permission. */
export const NODE_NOTIFICATION_PREFERENCE_DEFAULT = true;

/**
 * What the header bell can be in. `prompt` is the first-run state — the
 * preference is on but the browser has not been asked yet, so the bell is the
 * click that grants permission.
 */
export const NOTIFICATION_TOGGLE_STATE = {
  UNSUPPORTED: 'unsupported',
  BLOCKED: 'blocked',
  PROMPT: 'prompt',
  ON: 'on',
  OFF: 'off',
} as const;

export type NotificationToggleState =
  (typeof NOTIFICATION_TOGGLE_STATE)[keyof typeof NOTIFICATION_TOGGLE_STATE];

/** What a click on the bell should do, decided without touching the browser. */
export const NOTIFICATION_TOGGLE_ACTION = {
  NONE: 'none',
  REQUEST_PERMISSION: 'request_permission',
  ENABLE: 'enable',
  DISABLE: 'disable',
} as const;

export type NotificationToggleAction =
  (typeof NOTIFICATION_TOGGLE_ACTION)[keyof typeof NOTIFICATION_TOGGLE_ACTION];

/** Accessible name + tooltip for each bell state. */
export const NOTIFICATION_TOGGLE_COPY: Readonly<
  Record<NotificationToggleState, { label: string; title: string }>
> = {
  [NOTIFICATION_TOGGLE_STATE.UNSUPPORTED]: {
    label: 'Desktop alerts unavailable',
    title: "This browser can't show desktop notifications.",
  },
  [NOTIFICATION_TOGGLE_STATE.BLOCKED]: {
    label: 'Desktop alerts blocked',
    title: 'Notifications are blocked for this site — allow them in your browser settings.',
  },
  [NOTIFICATION_TOGGLE_STATE.PROMPT]: {
    label: 'Enable desktop alerts',
    title: 'Enable desktop alerts when a node finishes',
  },
  [NOTIFICATION_TOGGLE_STATE.ON]: {
    label: 'Disable desktop alerts',
    title: 'Desktop alerts are on for finished nodes — click to turn them off',
  },
  [NOTIFICATION_TOGGLE_STATE.OFF]: {
    label: 'Enable desktop alerts',
    title: 'Desktop alerts are off — click to turn them on',
  },
};

/** Alert copy for one finished node. */
export const NOTIFICATION_TEXT = {
  finishedTitle: (taskKey: string, nodeLabel: string) => `${nodeLabel} finished · ${taskKey}`,
  failedTitle: (taskKey: string, nodeLabel: string) => `${nodeLabel} failed · ${taskKey}`,
  finishedBody: 'The node completed its work. Open DevFlow to review its output.',
  failedBody: 'The node stopped with an error. Open DevFlow to see what went wrong.',
  /** One tag per node keeps a re-run from stacking alerts on the same step. */
  tag: (flowId: string, nodeKey: string) => `devflow:node:${flowId}:${nodeKey}`,
} as const;
