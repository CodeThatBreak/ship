// @vitest-environment jsdom

import '@/tests/setupDom';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { InputWaitHint } from '@/components/flows/components/InputWaitHint';
import { PanelShellHeader } from '@/components/flows/panels/components/shell/PanelShellHeader';
import type { Node } from '@/types/flow';
import { FLOW_STATUS } from '@/constants/flow';

const inputRequest: Node['artifacts'][number] = {
  id: 'art-q',
  kind: 'input_request',
  version: 1,
  status: 'draft',
  createdAt: '',
};

const waitingNode: Node = {
  id: 'node-wait',
  nodeKey: 'agent',
  type: 'agent',
  status: FLOW_STATUS.WAITING,
  artifacts: [inputRequest],
};

const sourceWaitNode: Node = {
  ...waitingNode,
  artifacts: [],
  trigger: { type: 'auto', waitFor: 'webhook', waitForApproval: false },
};

describe('InputWaitHint', () => {
  it('renders the reply hint for a waiting node with the input_request artifact', () => {
    render(<InputWaitHint node={waitingNode} />);
    expect(screen.getByRole('note', { name: 'Agent waiting for your reply' })).toBeInTheDocument();
    expect(screen.getByText('The agent is waiting for your reply')).toBeInTheDocument();
  });

  it('renders nothing for a waiting node without the artifact', () => {
    const { container } = render(<InputWaitHint node={sourceWaitNode} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('renders nothing for a non-waiting node', () => {
    const { container } = render(<InputWaitHint node={{ ...waitingNode, status: FLOW_STATUS.RUNNING }} />);
    expect(container).toBeEmptyDOMElement();
  });
});

describe('PanelShellHeader waiting chip', () => {
  it('renders "waiting for your input" when the input hold holds', () => {
    render(<PanelShellHeader node={waitingNode} />);
    expect(screen.getByText('waiting for your input')).toBeInTheDocument();
  });

  it('renders "waiting on <source>" for an event-source wait', () => {
    render(<PanelShellHeader node={sourceWaitNode} />);
    expect(screen.getByText('waiting on webhook')).toBeInTheDocument();
  });

  it('renders plain "waiting" when neither hold nor source applies', () => {
    render(<PanelShellHeader node={{ ...waitingNode, artifacts: [], trigger: undefined }} />);
    expect(screen.getByText('waiting')).toBeInTheDocument();
  });
});
