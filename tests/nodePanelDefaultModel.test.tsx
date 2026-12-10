// @vitest-environment jsdom

import '@/tests/setupDom';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import NodePanel from '@/components/flows/panels/components/node/NodePanel';
import { RUN_MODE } from '@/constants/execution';
import type { FlowData, Node } from '@/types/flow';

vi.mock('@/components/flows/panels/panelFactory', async () => {
  const React = await import('react');
  const { useNodePanel } = await import('@/components/flows/panels/context');
  const Probe = () => {
    const { model, modelChoice } = useNodePanel();
    return React.createElement('div', {
      'data-testid': 'model-probe',
      'data-model': model,
      'data-choice-id': modelChoice?.id ?? '',
    });
  };
  return { resolveNodePanel: () => ({ panel: Probe, chat: null }) };
});

const node: Node = { id: 'node-1', nodeKey: 'build', type: 'build', status: 'pending', artifacts: [] };

const flowWithMode = (executionMode: string): FlowData => ({
  id: 'flow-1',
  name: 'Flow',
  status: 'active',
  executionMode,
  nodes: [node],
  task: { key: 'TASK-1', summary: 'Summary', status: 'open', issueType: 'task', priority: 'medium', externalUrl: '' },
});

const renderPanel = (executionMode: string) =>
  render(
    <NodePanel
      flow={flowWithMode(executionMode)}
      node={node}
      action={vi.fn()}
      actionAsync={vi.fn(async () => ({}))}
      actionPending={false}
      actionError={null}
      resetAction={vi.fn()}
      retryAction={vi.fn()}
    />
  );

describe('NodePanel default model', () => {
  // A prefilled per-run model short-circuits the server's resolution
  // (per-run → settings default_model → env), so neither mode may prefill.
  it('local flows start unpicked so the settings default model applies', () => {
    renderPanel(RUN_MODE.LOCAL);
    const probe = screen.getByTestId('model-probe');
    expect(probe.dataset.model).toBe('');
    expect(probe.dataset.choiceId).toBe('');
  });

  it('cloud flows start unpicked so the settings default model applies', () => {
    renderPanel(RUN_MODE.CLOUD);
    const probe = screen.getByTestId('model-probe');
    expect(probe.dataset.model).toBe('');
    expect(probe.dataset.choiceId).toBe('');
  });
});
