// @vitest-environment jsdom

import '@/tests/setupDom';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WaitBanner } from '@/components/flows/panels/components/shell/WaitBanner';
import type { FlowData, Node } from '@/types/flow';

const { apiFetchMock } = vi.hoisted(() => ({ apiFetchMock: vi.fn() }));
vi.mock('@/hooks/localApiToken', () => ({ apiFetch: apiFetchMock }));

const node: Node = {
  id: 'node-wait',
  nodeKey: 'wait',
  type: 'wait_for',
  status: 'waiting',
  artifacts: [],
};

const flow: FlowData = {
  id: 'flow-wait',
  name: 'Wait flow',
  status: 'running',
  hooks: [
    {
      id: 'hook-wait',
      flowId: 'flow-wait',
      nodeKey: 'wait',
      secret: '••••••',
      filter: null,
    },
  ],
  task: {
    key: 'WAIT-1',
    summary: 'Wait',
    status: 'open',
    issueType: 'task',
    priority: 'medium',
    externalUrl: '',
  },
  nodes: [node],
};

const writeText = vi.fn<(text: string) => Promise<void>>();

beforeEach(() => {
  apiFetchMock.mockReset();
  writeText.mockReset();
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText },
  });
});

afterEach(() => {
  Reflect.deleteProperty(navigator, 'clipboard');
});

describe('WaitBanner Copy curl', () => {
  it('shows loading, then copied feedback after the clipboard write succeeds', async () => {
    let resolveCopy: (() => void) | undefined;
    writeText.mockImplementation(
      () =>
        new Promise<void>(resolve => {
          resolveCopy = resolve;
        })
    );
    apiFetchMock.mockResolvedValue(new Response(JSON.stringify({ secret: 'secret-value' }), { status: 200 }));
    render(<WaitBanner flow={flow} node={node} />);

    fireEvent.click(screen.getByRole('button', { name: 'Copy curl example' }));
    expect(await screen.findByRole('button', { name: 'Copying…' })).toBeDisabled();
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    if (!resolveCopy) throw new Error('Clipboard promise was not created');
    resolveCopy();

    expect(await screen.findByRole('button', { name: 'Copied' })).toBeEnabled();
    expect(writeText.mock.calls[0]?.[0]).toContain('/api/hooks/hook-wait');
    expect(writeText.mock.calls[0]?.[0]).toContain('x-devflow-secret: secret-value');
  });

  it('shows retryable error feedback when the secret cannot be loaded', async () => {
    apiFetchMock.mockResolvedValue(new Response('{}', { status: 500 }));
    render(<WaitBanner flow={flow} node={node} />);

    fireEvent.click(screen.getByRole('button', { name: 'Copy curl example' }));

    expect(await screen.findByRole('button', { name: 'Copy failed — retry' })).toBeEnabled();
    expect(writeText).not.toHaveBeenCalled();
  });

  it('shows retryable error feedback when the clipboard rejects', async () => {
    apiFetchMock.mockResolvedValue(new Response(JSON.stringify({ secret: 'secret-value' }), { status: 200 }));
    writeText.mockRejectedValue(new Error('Clipboard denied'));
    render(<WaitBanner flow={flow} node={node} />);

    fireEvent.click(screen.getByRole('button', { name: 'Copy curl example' }));

    expect(await screen.findByRole('button', { name: 'Copy failed — retry' })).toBeEnabled();
  });

  it('does not offer Copy curl without a matching hook', () => {
    render(<WaitBanner flow={{ ...flow, hooks: [] }} node={node} />);
    expect(screen.queryByRole('button', { name: 'Copy curl example' })).not.toBeInTheDocument();
  });
});
