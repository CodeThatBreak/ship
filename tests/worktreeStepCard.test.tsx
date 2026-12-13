/**
 * The shared WorktreeStepCard (§2.4 promotion): every worktree-running node's
 * panel shows the ensure's phase tracker; worktree-free panels render nothing.
 * The feed's worktree-group events (coded rows, values in named `data` keys)
 * drive the statuses — a fatal setup failure fails the card loudly, the deps
 * failure shows as an error row while the step stays done.
 */
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { FeedEvent } from '@/components/chat/timeline';
import { EVENT_CODE } from '@/constants/eventCodes';
import { FLOW_STATUS } from '@/constants/flow';
import { WorktreeStepCard } from '@/components/flows/panels/worktree/components/WorktreeStepCard';
import { NodePanelContext, type NodePanelContextValue } from '@/components/flows/panels/context';
import type { Node } from '@/types/flow';

const node: Node = {
  id: 'node-1',
  nodeKey: 'agent_node',
  type: 'nt_agent',
  kind: 'agent',
  status: FLOW_STATUS.RUNNING,
  capabilities: { panelTitle: 'Agent node' },
  config: {},
  artifacts: [],
};

const contextFor = (nodeOverride: Partial<Node>, events: FeedEvent[]): NodePanelContextValue => ({
  flow: {} as NodePanelContextValue['flow'],
  node: { ...node, ...nodeOverride },
  action: () => undefined,
  actionAsync: async () => undefined,
  actionPending: false,
  actionError: null,
  resetAction: () => undefined,
  retryAction: () => undefined,
  events,
  model: '',
  modelChoice: null,
  setModelChoice: () => undefined,
});

const ev = (id: string, type: string, message: string, data: Record<string, unknown> | null, createdAt: string): FeedEvent => ({
  id,
  flowId: 'flw_1',
  nodeId: 'node-1',
  type,
  message,
  data,
  createdAt,
});

const worktreeCoded = (id: string, code: string, message: string, createdAt: string, data: Record<string, unknown> = {}) => ({
  ...ev(id, 'lifecycle', message, data, createdAt),
  code,
  activityGroup: 'worktree',
});

const render = (context: NodePanelContextValue): string =>
  renderToStaticMarkup(createElement(NodePanelContext.Provider, { value: context }, createElement(WorktreeStepCard)));

describe('WorktreeStepCard', () => {
  it('renders nothing when the node has no worktree-group activity', () => {
    const html = render(contextFor({}, [ev('e1', 'lifecycle', 'unrelated', null, 't1')]));
    expect(html).toBe('');
  });

  it('renders nothing for a node without worktree events at all', () => {
    expect(render(contextFor({}, []))).toBe('');
  });

  it('shows the ensure active with the setup row while the worktree is mid-flight', () => {
    const html = render(
      contextFor(
        { status: FLOW_STATUS.RUNNING },
        [worktreeCoded('e1', EVENT_CODE.WORKTREE_SETUP_STARTED, 'setting up worktree (branch dev/flow-1)…', 't1', { branch: 'dev/flow-1' })]
      )
    );
    expect(html).toContain('Worktree setup');
    expect(html).toContain('Setting up worktree');
    expect(html).toContain('dev/flow-1');
  });

  it('collapses a done card (rows behind the toggle, count on the header)', () => {
    const html = render(
      contextFor(
        { status: FLOW_STATUS.RUNNING },
        [
          worktreeCoded('e1', EVENT_CODE.WORKTREE_SETUP_STARTED, 'setting up worktree (branch dev/flow-1)…', 't1', { branch: 'dev/flow-1' }),
          worktreeCoded('e2', EVENT_CODE.WORKTREE_READY, 'worktree created at /wt (branch dev/flow-1)', 't2', { reused: false, worktree: '/wt' }),
          worktreeCoded('e3', EVENT_CODE.WORKTREE_DEPS_READY, 'worktree deps ready: npm ci', 't3', { actions: ['npm ci'] }),
        ]
      )
    );
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain('2 items'); // the ready marker closed the setup row in place
    expect(html).not.toContain('Worktree created');
  });

  it('fails loudly on a fatal setup failure and starts expanded', () => {
    const html = render(
      contextFor(
        { status: FLOW_STATUS.FAILED },
        [
          worktreeCoded('e1', EVENT_CODE.WORKTREE_SETUP_STARTED, 'setting up worktree (branch dev/flow-1)…', 't1'),
          worktreeCoded('e2', EVENT_CODE.WORKTREE_SETUP_FAILED, 'worktree setup failed (no space left on device)', 't2'),
        ]
      )
    );
    expect(html).toContain('worktree setup failed (no space left on device)');
    expect(html).toContain('aria-expanded="true"');
  });

  it('shows the non-fatal deps failure as an error row, expanded even on a done card', () => {
    const html = render(
      contextFor(
        { status: FLOW_STATUS.DONE },
        [
          worktreeCoded('e1', EVENT_CODE.WORKTREE_DEPS_STARTED, 'setting up worktree deps (auto)…', 't1'),
          worktreeCoded('e2', EVENT_CODE.WORKTREE_DEPS_FAILED, 'worktree deps setup failed: network unreachable', 't2'),
        ]
      )
    );
    expect(html).toContain('worktree deps setup failed: network unreachable');
  });

  it('gates on the node id — another node\u2019s worktree events render nothing here', () => {
    const stranger = { ...worktreeCoded('e1', EVENT_CODE.WORKTREE_SETUP_STARTED, 'setting up worktree', 't1'), nodeId: 'node-2' };
    expect(render(contextFor({}, [stranger]))).toBe('');
  });
});
