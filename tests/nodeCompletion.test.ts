import { describe, expect, it } from 'vitest';
import { FLOW_STATUS } from '@/constants/flow';
import {
  NOTIFICATION_TOGGLE_ACTION,
  NOTIFICATION_TOGGLE_STATE,
} from '@/components/flows/notifications/constants/nodeNotifications';
import {
  nodeTransitionsOf,
  notificationToggleAction,
  notificationToggleState,
  type NodeStatusSnapshot,
} from '@/components/flows/notifications/utils/nodeCompletion';

const node = (
  nodeKey: string,
  status: string,
  overrides: Partial<NodeStatusSnapshot> = {},
): NodeStatusSnapshot => ({ nodeKey, status, ...overrides });

describe('notificationToggleState', () => {
  it('reports unsupported and blocked before the preference matters', () => {
    expect(notificationToggleState(true, 'unsupported')).toBe(NOTIFICATION_TOGGLE_STATE.UNSUPPORTED);
    expect(notificationToggleState(true, 'denied')).toBe(NOTIFICATION_TOGGLE_STATE.BLOCKED);
  });

  it('separates "opted in but not asked yet" from fully on', () => {
    expect(notificationToggleState(true, 'default')).toBe(NOTIFICATION_TOGGLE_STATE.PROMPT);
    expect(notificationToggleState(true, 'granted')).toBe(NOTIFICATION_TOGGLE_STATE.ON);
  });

  it('reports off whatever the permission once opted out', () => {
    expect(notificationToggleState(false, 'granted')).toBe(NOTIFICATION_TOGGLE_STATE.OFF);
    expect(notificationToggleState(false, 'default')).toBe(NOTIFICATION_TOGGLE_STATE.OFF);
  });
});

describe('notificationToggleAction', () => {
  it('does nothing when the browser will not show alerts', () => {
    expect(notificationToggleAction(NOTIFICATION_TOGGLE_STATE.UNSUPPORTED)).toBe(
      NOTIFICATION_TOGGLE_ACTION.NONE,
    );
    expect(notificationToggleAction(NOTIFICATION_TOGGLE_STATE.BLOCKED)).toBe(
      NOTIFICATION_TOGGLE_ACTION.NONE,
    );
  });

  it('asks for permission on first use and flips the preference after', () => {
    expect(notificationToggleAction(NOTIFICATION_TOGGLE_STATE.PROMPT)).toBe(
      NOTIFICATION_TOGGLE_ACTION.REQUEST_PERMISSION,
    );
    expect(notificationToggleAction(NOTIFICATION_TOGGLE_STATE.ON)).toBe(
      NOTIFICATION_TOGGLE_ACTION.DISABLE,
    );
    expect(notificationToggleAction(NOTIFICATION_TOGGLE_STATE.OFF)).toBe(
      NOTIFICATION_TOGGLE_ACTION.ENABLE,
    );
  });
});

describe('nodeTransitionsOf', () => {
  it('reports a node that just finished its work', () => {
    const before = [node('a11y_fix', FLOW_STATUS.RUNNING), node('pipeline', FLOW_STATUS.PENDING)];
    const after = [node('a11y_fix', FLOW_STATUS.DONE), node('pipeline', FLOW_STATUS.PENDING)];

    expect(nodeTransitionsOf(before, after)).toEqual([
      { nodeKey: 'a11y_fix', nodeLabel: 'a11y_fix', status: FLOW_STATUS.DONE },
    ]);
  });

  it('reports a failure, not just a success', () => {
    const after = [node('a11y_fix', FLOW_STATUS.FAILED)];

    expect(nodeTransitionsOf([node('a11y_fix', FLOW_STATUS.RUNNING)], after)).toEqual([
      { nodeKey: 'a11y_fix', nodeLabel: 'a11y_fix', status: FLOW_STATUS.FAILED },
    ]);
  });

  it('stays quiet for a node that was already finished (reload, poll re-delivery)', () => {
    const done = node('a11y_fix', FLOW_STATUS.DONE);

    expect(nodeTransitionsOf([done], [done])).toEqual([]);
  });

  it('stays quiet for statuses that are not a completion', () => {
    const before = [node('review', FLOW_STATUS.PENDING)];
    const after = [node('review', FLOW_STATUS.RUNNING)];

    expect(nodeTransitionsOf(before, after)).toEqual([]);
  });

  it('treats a skipped branch as no work done, not a completion', () => {
    const before = [node('resolve', FLOW_STATUS.WAITING)];
    const after = [node('resolve', FLOW_STATUS.SKIPPED)];

    expect(nodeTransitionsOf(before, after)).toEqual([]);
  });

  it('ignores nodes that appear without a previous status (not a transition)', () => {
    expect(nodeTransitionsOf([], [node('late', FLOW_STATUS.DONE)])).toEqual([]);
  });

  it('prefers the instance label, then the template name, then the key', () => {
    const after = [
      node('a', FLOW_STATUS.DONE, { label: 'Accessibility fix' }),
      node('b', FLOW_STATUS.DONE, { templateName: 'Pipeline' }),
      node('c', FLOW_STATUS.DONE),
    ];

    expect(
      nodeTransitionsOf(
        [
          node('a', FLOW_STATUS.RUNNING),
          node('b', FLOW_STATUS.RUNNING),
          node('c', FLOW_STATUS.RUNNING),
        ],
        after,
      ).map((c) => c.nodeLabel),
    ).toEqual(['Accessibility fix', 'Pipeline', 'c']);
  });
});
