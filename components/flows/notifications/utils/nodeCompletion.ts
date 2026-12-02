import type { Node } from '@/types/flow';
import {
  NOTIFIABLE_NODE_STATUSES,
  NOTIFICATION_TOGGLE_ACTION,
  NOTIFICATION_TOGGLE_STATE,
  type NotifiableNodeStatus,
  type NotificationToggleAction,
  type NotificationToggleState,
} from '../constants/nodeNotifications';
import type { NotificationPermissionState } from './desktopNotification';

/** The minimum a node snapshot needs for completion detection. */
export type NodeStatusSnapshot = Pick<Node, 'nodeKey' | 'status'> & {
  label?: string | null;
  templateName?: string | null;
};

/** A node that finished the work it was started for. */
export type NodeCompletion = {
  nodeKey: string;
  nodeLabel: string;
  status: NotifiableNodeStatus;
};

const isNotifiableStatus = (status: string): status is NotifiableNodeStatus =>
  (NOTIFIABLE_NODE_STATUSES as readonly string[]).includes(status);

/** Template label first, then the instance label, then the raw key. */
const nodeLabelOf = (node: NodeStatusSnapshot): string =>
  node.label || node.templateName || node.nodeKey;

/**
 * The bell's state, derived from the stored preference and the browser
 * permission. Permission wins over preference: a user who opted in still can't
 * be alerted while the browser blocks the site, and the bell has to say so.
 */
export const notificationToggleState = (
  enabled: boolean,
  permission: NotificationPermissionState,
): NotificationToggleState => {
  if (permission === 'unsupported') return NOTIFICATION_TOGGLE_STATE.UNSUPPORTED;
  if (permission === 'denied') return NOTIFICATION_TOGGLE_STATE.BLOCKED;
  if (!enabled) return NOTIFICATION_TOGGLE_STATE.OFF;
  return permission === 'granted'
    ? NOTIFICATION_TOGGLE_STATE.ON
    : NOTIFICATION_TOGGLE_STATE.PROMPT;
};

/** What clicking the bell does in each state — the toggle stays a pure decision. */
export const notificationToggleAction = (
  state: NotificationToggleState,
): NotificationToggleAction => {
  switch (state) {
    case NOTIFICATION_TOGGLE_STATE.UNSUPPORTED:
    case NOTIFICATION_TOGGLE_STATE.BLOCKED:
      return NOTIFICATION_TOGGLE_ACTION.NONE;
    case NOTIFICATION_TOGGLE_STATE.PROMPT:
      return NOTIFICATION_TOGGLE_ACTION.REQUEST_PERMISSION;
    case NOTIFICATION_TOGGLE_STATE.ON:
      return NOTIFICATION_TOGGLE_ACTION.DISABLE;
    case NOTIFICATION_TOGGLE_STATE.OFF:
      return NOTIFICATION_TOGGLE_ACTION.ENABLE;
  }
};

/**
 * Completions revealed by diffing two snapshots — the precise signal for
 * "the node just finished its work". A node already in a terminal status moves
 * nowhere and stays silent, so reloading a finished flow never re-alerts.
 *
 * `skipped` is deliberately excluded: a branch that was never taken did no
 * work, and a flow with several non-taken branches would wake the user for
 * each one.
 */
export const nodeTransitionsOf = (
  previous: readonly NodeStatusSnapshot[],
  next: readonly NodeStatusSnapshot[],
): NodeCompletion[] => {
  const before = new Map(previous.map((node) => [node.nodeKey, node.status]));
  return next.flatMap((node) => {
    const was = before.get(node.nodeKey);
    if (was === undefined || was === node.status) return [];
    if (!isNotifiableStatus(node.status)) return [];
    return [{ nodeKey: node.nodeKey, nodeLabel: nodeLabelOf(node), status: node.status }];
  });
};
