// @vitest-environment jsdom

import '@/tests/setupDom';
import { render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FLOW_STATUS } from '@/constants/flow';
import type { Node } from '@/types/flow';
import { useNodeCompletionNotifications } from '@/components/flows/notifications/hooks/useNodeCompletionNotifications';

type Permission = 'default' | 'denied' | 'granted';

const installNotificationApi = (permission: Permission) => {
  const constructed: { title: string; options: NotificationOptions }[] = [];
  class FakeNotification {
    static permission: Permission = permission;
    static requestPermission = vi.fn(async () => permission);
    onclick: (() => void) | null = null;
    constructor(title: string, options: NotificationOptions = {}) {
      constructed.push({ title, options });
    }
    close = vi.fn();
  }
  vi.stubGlobal('Notification', FakeNotification);
  return constructed;
};

const node = (nodeKey: string, status: string, templateName = ''): Node => ({
  id: nodeKey,
  nodeKey,
  type: 'agent',
  status,
  templateName,
  artifacts: [],
});

const Watch = ({
  nodes,
  enabled = true,
}: {
  nodes: Node[];
  enabled?: boolean;
}) => {
  useNodeCompletionNotifications({
    flowId: 'flow-1',
    taskKey: 'A11Y-1',
    nodes,
    enabled,
  });
  return null;
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('useNodeCompletionNotifications', () => {
  it('notifies with the node label and task key when a node finishes', () => {
    const constructed = installNotificationApi('granted');
    const { rerender } = render(<Watch nodes={[node('a11y_fix', FLOW_STATUS.RUNNING, 'A11y fix')]} />);

    rerender(<Watch nodes={[node('a11y_fix', FLOW_STATUS.DONE, 'A11y fix')]} />);

    expect(constructed).toHaveLength(1);
    expect(constructed[0].title).toBe('A11y fix finished · A11Y-1');
    expect(constructed[0].options.tag).toBe('devflow:node:flow-1:a11y_fix');
  });

  it('reports a failure as a failure, not a completion', () => {
    const constructed = installNotificationApi('granted');
    const { rerender } = render(<Watch nodes={[node('pipeline', FLOW_STATUS.RUNNING, 'Pipeline')]} />);

    rerender(<Watch nodes={[node('pipeline', FLOW_STATUS.FAILED, 'Pipeline')]} />);

    expect(constructed[0].title).toBe('Pipeline failed · A11Y-1');
    expect(constructed[0].options.body).toContain('stopped with an error');
  });

  it('stays silent for a node that was already finished on mount', () => {
    const constructed = installNotificationApi('granted');
    render(<Watch nodes={[node('a11y_fix', FLOW_STATUS.DONE)]} />);

    expect(constructed).toHaveLength(0);
  });

  it('stays silent across a poll that re-delivers the same finished node', () => {
    const constructed = installNotificationApi('granted');
    const { rerender } = render(<Watch nodes={[node('a11y_fix', FLOW_STATUS.RUNNING)]} />);
    rerender(<Watch nodes={[node('a11y_fix', FLOW_STATUS.DONE)]} />);
    rerender(<Watch nodes={[node('a11y_fix', FLOW_STATUS.DONE)]} />);

    expect(constructed).toHaveLength(1);
  });

  it('alerts again when the same node is re-run and fails', () => {
    const constructed = installNotificationApi('granted');
    const { rerender } = render(<Watch nodes={[node('a11y_fix', FLOW_STATUS.DONE)]} />);
    rerender(<Watch nodes={[node('a11y_fix', FLOW_STATUS.RUNNING)]} />);
    rerender(<Watch nodes={[node('a11y_fix', FLOW_STATUS.FAILED)]} />);

    expect(constructed).toHaveLength(1);
    expect(constructed[0].title).toContain('failed');
  });

  it('does not notify while alerts are off, and does not replay them when switched on', () => {
    const constructed = installNotificationApi('granted');
    const { rerender } = render(
      <Watch nodes={[node('a11y_fix', FLOW_STATUS.RUNNING)]} enabled={false} />,
    );

    rerender(<Watch nodes={[node('a11y_fix', FLOW_STATUS.DONE)]} enabled={false} />);
    expect(constructed).toHaveLength(0);

    // switching on must not re-announce the completion that already happened
    rerender(<Watch nodes={[node('a11y_fix', FLOW_STATUS.DONE)]} enabled />);
    expect(constructed).toHaveLength(0);
  });

  it('never touches the browser when permission was never granted', () => {
    const constructed = installNotificationApi('default');
    const { rerender } = render(<Watch nodes={[node('a11y_fix', FLOW_STATUS.RUNNING)]} />);

    rerender(<Watch nodes={[node('a11y_fix', FLOW_STATUS.DONE)]} />);

    expect(constructed).toHaveLength(0);
  });
});
