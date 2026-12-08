// @vitest-environment jsdom

import '@/tests/setupDom';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import NodeChat from '@/components/flows/panels/components/node/NodeChat';
import { NodePanelContext, type NodePanelContextValue } from '@/components/flows/panels/context';
import type { FlowData, Node } from '@/types/flow';

/**
 * The composer's §3.5 advisory (prompt-mechanism P3/U4): a USER-edited prompt
 * body with unregistered `{{token}}`s keeps them verbatim — the prefill read
 * reports them as `warnings` and the rail surfaces them as a non-blocking
 * banner (the send stays enabled; the tokens reach the model as-is).
 */

const { useNodePromptMock, chatPanelMock } = vi.hoisted(() => ({
  useNodePromptMock: vi.fn(),
  chatPanelMock: vi.fn(),
}));

vi.mock('@/hooks/useFlowChat', () => ({ useNodePrompt: useNodePromptMock }));
vi.mock('@/components/flows/panels/hooks/useNodeChatBindings', () => ({
  useNodeChatBindings: () => ({
    busy: false,
    nodeKeysByNodeId: {},
    nodeStatusByNodeId: {},
  }),
}));
vi.mock('@/components/chat/feed/ChatPanel', () => ({
  default: (props: {
    initialDraft?: string;
    placeholder?: string;
    sendLabel: string;
    caption?: React.ReactNode;
    error?: React.ReactNode;
  }) => {
    chatPanelMock(props);
    return (
      <div>
        {props.caption}
        {props.error}
        <input aria-label="Message" placeholder={props.placeholder} defaultValue={props.initialDraft} />
        <button type="button">{props.sendLabel}</button>
      </div>
    );
  },
}));

const node: Node = {
  id: 'node-review',
  nodeKey: 'review',
  type: 'review',
  status: 'pending',
  config: {},
  capabilities: { refinable: true, promptNode: 'review', startLabel: 'Start review' },
  artifacts: [],
};

const flow: FlowData = {
  id: 'flow-review',
  name: 'Review flow',
  status: 'active',
  nodes: [node],
  task: {
    key: 'DEV-2',
    summary: 'Review',
    status: 'In Progress',
    issueType: 'Story',
    priority: 'High',
    externalUrl: '',
  },
};

function context(): NodePanelContextValue {
  return {
    flow,
    node,
    action: vi.fn(),
    actionAsync: vi.fn().mockResolvedValue({}),
    actionPending: false,
    actionError: null,
    resetAction: vi.fn(),
    retryAction: vi.fn(),
    events: [],
    model: 'model-x',
    modelChoice: null,
    setModelChoice: vi.fn(),
  };
}

function renderNodeChat() {
  return render(
    <NodePanelContext.Provider value={context()}>
      <NodeChat />
    </NodePanelContext.Provider>
  );
}

describe('NodeChat prompt warnings (§3.5 advisory)', () => {
  beforeEach(() => {
    chatPanelMock.mockClear();
  });

  it('renders the non-blocking banner with the warning lines when the preview reports warnings', async () => {
    useNodePromptMock.mockReturnValue({
      data: {
        prompt: 'Check {{foo}} please',
        warnings: ['unknown prompt variable {{foo}} in the prompt body'],
      },
      isLoading: false,
      error: null,
      refetch: vi.fn(),
    });

    renderNodeChat();

    const banner = screen.getByRole('note', { name: 'Prompt check' });
    // the banner collapses to a chip by default — the warning lines live
    // one click away inside the collapsible content
    const user = userEvent.setup();
    await user.click(within(banner).getByRole('button'));
    expect(within(banner).getByText('unknown prompt variable {{foo}} in the prompt body')).toBeInTheDocument();
    // advisory only — the composer still prefills and the send stays available
    expect(screen.getByRole('textbox', { name: 'Message' })).toHaveValue('Check {{foo}} please');
    expect(screen.getByRole('button', { name: 'Start review' })).toBeInTheDocument();
  });

  it('renders nothing when the preview has no warnings — no reserved space', () => {
    useNodePromptMock.mockReturnValue({
      data: { prompt: 'Clean body', warnings: [] },
      isLoading: false,
      error: null,
      refetch: vi.fn(),
    });

    renderNodeChat();

    expect(screen.queryByRole('note', { name: 'Prompt check' })).not.toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Message' })).toBeInTheDocument();
  });

  it('keeps the loading skeleton unchanged — the banner waits for the loaded data', () => {
    useNodePromptMock.mockReturnValue({
      data: undefined,
      isLoading: true,
      error: null,
      refetch: vi.fn(),
    });

    const view = renderNodeChat();

    expect(view.container.querySelector('[data-slot="skeleton"]')).not.toBeNull();
    expect(screen.queryByRole('note', { name: 'Prompt check' })).not.toBeInTheDocument();
  });

  it('keeps the failed read blocking with its retry — no advisory on top of an error', () => {
    useNodePromptMock.mockReturnValue({
      data: undefined,
      isLoading: false,
      error: new Error('prompt read failed'),
      refetch: vi.fn(),
    });

    renderNodeChat();

    expect(screen.getByRole('alert')).toHaveTextContent('prompt read failed');
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
    expect(screen.queryByRole('note', { name: 'Prompt check' })).not.toBeInTheDocument();
  });
});
