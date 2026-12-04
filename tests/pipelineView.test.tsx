// @vitest-environment jsdom

import '@/tests/setupDom';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import PipelineView from '@/components/flows/panels/views/components/pipelineView/PipelineView';
import { NodePanelContext, type ActionPayload, type NodePanelContextValue } from '@/components/flows/panels/context';
import type { FeedEvent } from '@/components/chat/timeline';
import { FLOW_ACTION, FLOW_STATUS } from '@/constants/flow';
import type { BranchRow, FlowData, Node } from '@/types/flow';

function makeNode(overrides: Partial<Node> = {}): Node {
  return {
    id: 'node-pipeline',
    nodeKey: 'ci',
    type: 'pipeline',
    status: FLOW_STATUS.PENDING,
    config: {
      max_fix_attempts: 3,
      poll_interval_sec: 20,
      play_manual_jobs: true,
      auto_trigger_pipeline: true,
      gate_timeout_min: 80,
    },
    artifacts: [],
    ...overrides,
  };
}

const baseFlow: FlowData = {
  id: 'flow-pipeline',
  name: 'Pipeline flow',
  status: FLOW_STATUS.ACTIVE,
  mrIid: 1,
  mrUrl: 'https://git.example.com/o/r/-/merge_requests/1',
  mrBranch: 'main',
  branches: [],
  task: {
    key: 'DEV-1',
    summary: 'Pipeline',
    status: 'In Progress',
    issueType: 'Story',
    priority: 'High',
    prdText: '',
    figmaUrls: [],
    externalUrl: '',
  },
  nodes: [],
};

interface RenderPipelineOptions {
  node?: Node;
  flow?: FlowData;
  action?: NodePanelContextValue['action'];
  actionAsync?: NodePanelContextValue['actionAsync'];
  actionPending?: boolean;
  actionError?: unknown;
  resetAction?: NodePanelContextValue['resetAction'];
  retryAction?: NodePanelContextValue['retryAction'];
  events?: FeedEvent[];
}

function renderPipeline(options: RenderPipelineOptions = {}) {
  const node = options.node ?? makeNode();
  const flow = options.flow ?? baseFlow;
  const action = options.action ?? vi.fn<(a: string, b?: ActionPayload) => void>();
  const actionAsync =
    options.actionAsync ?? vi.fn<(a: string, b?: ActionPayload) => Promise<unknown>>().mockResolvedValue({});
  const actionPending = options.actionPending ?? false;
  const actionError = options.actionError ?? null;
  const resetAction = options.resetAction ?? vi.fn();
  const retryAction = options.retryAction ?? vi.fn();
  const events = options.events ?? [];

  const contextFor = (nextNode: Node, nextFlow: FlowData): NodePanelContextValue => ({
    flow: { ...nextFlow, nodes: [nextNode] },
    node: nextNode,
    action,
    actionAsync,
    actionPending,
    actionError,
    resetAction,
    retryAction,
    events,
    model: 'model-x',
    modelChoice: null,
    setModelChoice: vi.fn(),
  });
  const tree = (context: NodePanelContextValue) => (
    <NodePanelContext.Provider value={context}>
      <PipelineView />
    </NodePanelContext.Provider>
  );
  const view = render(tree(contextFor(node, flow)));

  return {
    action,
    actionAsync,
    resetAction,
    retryAction,
    unmount: view.unmount,
    rerenderPipeline: (next: RenderPipelineOptions = {}) => {
      const nextNode = next.node ?? node;
      const nextFlow = next.flow ?? flow;
      view.rerender(tree(contextFor(nextNode, nextFlow)));
    },
  };
}

function branchFact(name: string, mrIid: number): BranchRow {
  return {
    id: `branch-${mrIid}`,
    flowId: baseFlow.id,
    name,
    status: FLOW_STATUS.DONE,
    mrIid,
    mrUrl: `https://git.example.com/o/r/-/merge_requests/${mrIid}`,
    order: mrIid,
  };
}

function failureEvent(message: string): FeedEvent {
  return {
    id: 'event-pipeline-failure',
    flowId: baseFlow.id,
    nodeId: 'node-pipeline',
    type: 'error',
    message,
    data: { nodeKey: 'ci' },
    createdAt: '2026-11-29T12:50:58.818Z',
  };
}

const successOutput = { pipelineId: 7, status: 'success', fixes: 1 };
const failedOutput = { pipelineId: 7, status: 'failed', fixes: 2 };

describe('PipelineView', () => {
  it('opens a run-input modal, explains consequences, and submits the selected node', async () => {
    const user = userEvent.setup();
    const { actionAsync } = renderPipeline({ node: makeNode({ nodeKey: 'selected-gate' }) });

    expect(screen.queryByRole('textbox', { name: 'Branch with an open MR' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Run CI gate' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('heading', { name: 'Run CI gate' })).toBeInTheDocument();
    expect(
      within(dialog).getByText('May create and start a pipeline when the merge request has none.')
    ).toBeInTheDocument();
    expect(within(dialog).getByText('May play manual CI jobs.')).toBeInTheDocument();
    expect(within(dialog).getByText('Up to 3 fix agents may push commits to the target branch.')).toBeInTheDocument();
    await user.type(within(dialog).getByRole('textbox', { name: 'Branch with an open MR' }), '  feature/external  ');
    await user.type(
      within(dialog).getByRole('textbox', { name: 'Fix guidance' }),
      'Fix the flaky integration test first.'
    );
    await user.click(within(dialog).getByRole('button', { name: 'Run gate on branch' }));

    await waitFor(() =>
      expect(actionAsync).toHaveBeenCalledWith(FLOW_ACTION.PIPELINE, {
        nodeKey: 'selected-gate',
        model: 'model-x',
        branch: 'feature/external',
        guidance: 'Fix the flaky integration test first.',
      })
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('submits the modal with Enter', async () => {
    const user = userEvent.setup();
    const { actionAsync } = renderPipeline();

    await user.click(screen.getByRole('button', { name: 'Run CI gate' }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByRole('textbox', { name: 'Branch with an open MR' }), 'feature/enter{Enter}');

    expect(actionAsync).toHaveBeenCalledWith(FLOW_ACTION.PIPELINE, {
      nodeKey: 'ci',
      model: 'model-x',
      branch: 'feature/enter',
      guidance: undefined,
    });
  });

  it('requires an explicit branch when multiple MRs make the fallback ambiguous', async () => {
    const user = userEvent.setup();
    const { actionAsync } = renderPipeline({
      flow: {
        ...baseFlow,
        mrIid: undefined,
        mrUrl: undefined,
        mrBranch: undefined,
        branches: [branchFact('feature/one', 2), branchFact('feature/two', 3)],
      },
    });

    expect(
      screen.getByText('Choose a branch with an open MR; this flow has multiple merge requests.')
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Run CI gate' }));
    const dialog = await screen.findByRole('dialog');
    const branch = within(dialog).getByRole('textbox', { name: 'Branch with an open MR' });
    expect(branch).toHaveAttribute('aria-required', 'true');
    await user.click(within(dialog).getByRole('button', { name: 'Run CI gate' }));

    expect(
      await within(dialog).findByText('Choose a branch because this flow has multiple merge requests.')
    ).toBeInTheDocument();
    expect(actionAsync).not.toHaveBeenCalled();
    await user.type(branch, 'feature/two');
    await user.click(within(dialog).getByRole('button', { name: 'Run gate on branch' }));
    expect(actionAsync).toHaveBeenCalledWith(FLOW_ACTION.PIPELINE, {
      nodeKey: 'ci',
      model: 'model-x',
      branch: 'feature/two',
      guidance: undefined,
    });
  });

  it('rejects a blank branch when URL/branch metadata establishes no usable MR', async () => {
    const user = userEvent.setup();
    const { actionAsync } = renderPipeline({
      flow: {
        ...baseFlow,
        mrIid: undefined,
        mrUrl: 'https://git.example.com/o/r/-/merge_requests/1',
        mrBranch: 'feature/url-only',
        branches: [
          {
            id: 'branch-url-only',
            flowId: baseFlow.id,
            name: 'feature/branch-url-only',
            status: FLOW_STATUS.DONE,
            mrUrl: 'https://git.example.com/o/r/-/merge_requests/2',
            order: 0,
          },
        ],
      },
    });

    await user.click(screen.getByRole('button', { name: 'Run CI gate' }));
    const dialog = await screen.findByRole('dialog');
    const branch = within(dialog).getByRole('textbox', { name: 'Branch with an open MR' });
    expect(branch).toHaveAttribute('aria-required', 'true');
    await user.click(within(dialog).getByRole('button', { name: 'Run CI gate' }));

    expect(
      await within(dialog).findByText('Enter a branch with an open MR because no default merge request is available.')
    ).toBeInTheDocument();
    expect(actionAsync).not.toHaveBeenCalled();
  });

  it('allows blank fallback when exactly one known branch MR exists', async () => {
    const user = userEvent.setup();
    const { actionAsync } = renderPipeline({
      flow: {
        ...baseFlow,
        mrIid: undefined,
        mrUrl: undefined,
        mrBranch: undefined,
        branches: [branchFact('feature/only', 2)],
      },
    });

    await user.click(screen.getByRole('button', { name: 'Run CI gate' }));
    const dialog = await screen.findByRole('dialog');
    const branch = within(dialog).getByRole('textbox', { name: 'Branch with an open MR' });
    expect(branch).not.toHaveAttribute('aria-required');
    await user.click(within(dialog).getByRole('button', { name: 'Run CI gate' }));

    expect(actionAsync).toHaveBeenCalledWith(FLOW_ACTION.PIPELINE, {
      nodeKey: 'ci',
      model: 'model-x',
      branch: undefined,
      guidance: undefined,
    });
  });

  it('hides Fix guidance and commit-pushing consequences when fixes are disabled', async () => {
    const user = userEvent.setup();
    renderPipeline({
      node: makeNode({
        config: {
          max_fix_attempts: 0,
          poll_interval_sec: 20,
          play_manual_jobs: false,
          auto_trigger_pipeline: false,
          gate_timeout_min: 80,
        },
      }),
    });

    await user.click(screen.getByRole('button', { name: 'Run CI gate' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).queryByRole('textbox', { name: 'Fix guidance' })).not.toBeInTheDocument();
    expect(
      within(dialog).getByText('Uses an existing pipeline; a missing pipeline is not started.')
    ).toBeInTheDocument();
    expect(within(dialog).getByText('Leaves manual CI jobs untouched.')).toBeInTheDocument();
    expect(
      within(dialog).getByText('Watch Mode records the CI result and continues; no fix agents will push commits.')
    ).toBeInTheDocument();
  });

  it('preserves the last external branch in the re-run modal', async () => {
    const user = userEvent.setup();
    const { actionAsync } = renderPipeline({
      node: makeNode({
        status: FLOW_STATUS.DONE,
        output: { ...successOutput, branchName: 'feature/external' },
      }),
    });

    await user.click(screen.getByRole('button', { name: 'Re-run CI gate' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('textbox', { name: 'Branch with an open MR' })).toHaveValue('feature/external');
    await user.click(within(dialog).getByRole('button', { name: 'Run gate on branch' }));
    expect(actionAsync).toHaveBeenCalledWith(FLOW_ACTION.PIPELINE, {
      nodeKey: 'ci',
      model: 'model-x',
      branch: 'feature/external',
      guidance: undefined,
    });
  });

  it('locks the modal and shows Starting… while the run action is pending', async () => {
    const user = userEvent.setup();
    let resolveAction: ((value: unknown) => void) | undefined;
    const actionAsync = vi.fn(
      () =>
        new Promise<unknown>(resolve => {
          resolveAction = resolve;
        })
    );
    renderPipeline({ actionAsync });

    await user.click(screen.getByRole('button', { name: 'Run CI gate' }));
    const dialog = await screen.findByRole('dialog');
    const branch = within(dialog).getByRole('textbox', { name: 'Branch with an open MR' });
    await user.click(within(dialog).getByRole('button', { name: 'Run CI gate' }));

    expect(branch).toBeDisabled();
    expect(within(dialog).getByRole('button', { name: 'Starting…' })).toBeDisabled();
    const form = branch.closest('form');
    if (!form) throw new Error('Pipeline input is not inside a form');
    expect(form).toHaveAttribute('aria-busy', 'true');
    await user.keyboard('{Escape}');
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    if (!resolveAction) throw new Error('Pipeline action promise was not created');
    resolveAction({});

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('shows the ready state with only ready-state actions', () => {
    renderPipeline();

    expect(screen.getByRole('heading', { name: 'Ready to run CI gate' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Run CI gate' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Configure' })).toBeInTheDocument();
  });

  it('shows the previous run labeled and hides green claims and configuration while running', () => {
    renderPipeline({
      node: makeNode({
        status: FLOW_STATUS.RUNNING,
        capabilities: { refinable: true },
        output: successOutput,
      }),
    });

    expect(screen.getByText(/Previous run — Pipeline #7 · success/)).toBeInTheDocument();
    expect(screen.queryByText(/Pipeline #7 is green/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Run CI gate' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Configure' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Stop gate' })).toBeInTheDocument();
  });

  it('shows nothing from a previous run while running when no run ever published', () => {
    renderPipeline({
      node: makeNode({ status: FLOW_STATUS.RUNNING, capabilities: { refinable: true } }),
    });

    expect(screen.queryByText(/Previous run/)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Stop gate' })).toBeInTheDocument();
  });

  it('preserves the wait banner and offers Cancel gate in the footer', async () => {
    const user = userEvent.setup();
    const { action } = renderPipeline({
      node: makeNode({ status: FLOW_STATUS.WAITING }),
      flow: {
        ...baseFlow,
        hooks: [
          {
            id: 'hook-ci',
            flowId: baseFlow.id,
            nodeKey: 'ci',
            secret: '••••••',
            filter: null,
          },
        ],
      },
    });

    expect(screen.getByText(/Waiting for its event source/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Copy curl example' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Configure' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Cancel gate' }));
    expect(action).toHaveBeenCalledWith(FLOW_ACTION.CANCEL, { nodeKey: 'ci' });
  });

  it('keeps the last result visible, labeled as the previous run, while waiting', () => {
    renderPipeline({
      node: makeNode({ status: FLOW_STATUS.WAITING, output: successOutput }),
    });

    expect(screen.getByText(/Previous run — Pipeline #7 · success/)).toBeInTheDocument();
    expect(screen.queryByText(/Pipeline #7 is green/)).not.toBeInTheDocument();
  });

  it('keeps the result visible at approval and wires approve/cancel actions', async () => {
    const user = userEvent.setup();
    const { action } = renderPipeline({
      node: makeNode({ status: FLOW_STATUS.AWAITING_APPROVAL, output: successOutput }),
    });

    expect(screen.getByText('Pipeline #7 is green after 1 fix run.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Configure' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Approve & continue' }));
    await user.click(screen.getByRole('button', { name: 'Cancel gate' }));
    expect(action).toHaveBeenCalledWith(FLOW_ACTION.APPROVE_NODE, { nodeKey: 'ci' });
    expect(action).toHaveBeenCalledWith(FLOW_ACTION.CANCEL, { nodeKey: 'ci' });
  });

  it('disables approval and cancellation while an action is pending', () => {
    renderPipeline({
      node: makeNode({ status: FLOW_STATUS.AWAITING_APPROVAL, output: successOutput }),
      actionPending: true,
    });
    expect(screen.getByRole('button', { name: 'Approve & continue' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Cancel gate' })).toBeDisabled();
  });

  it.each([successOutput, failedOutput])(
    'shows an informational approved footer for $status output without run actions',
    output => {
      renderPipeline({ node: makeNode({ status: FLOW_STATUS.APPROVED, output }) });
      expect(
        screen.getByText('Gate approved. The recorded pipeline result remains available above.')
      ).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Re-run CI gate' })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Configure' })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Cancel gate' })).not.toBeInTheDocument();
    }
  );

  it.each([successOutput, failedOutput])('allows done configuration and re-run for $status output', output => {
    renderPipeline({ node: makeNode({ status: FLOW_STATUS.DONE, output }) });
    expect(screen.getByRole('button', { name: 'Re-run CI gate' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Configure' })).toBeInTheDocument();
  });

  it('shows the failed result with host retry, re-run, and panel-specific retry labels', async () => {
    const user = userEvent.setup();
    const { action, actionAsync } = renderPipeline({
      node: makeNode({ status: FLOW_STATUS.FAILED, output: failedOutput }),
      events: [failureEvent('Pipeline run failed')],
    });

    expect(screen.getByText('This step failed')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Replay last input' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Retry pipeline #7' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Re-run CI gate' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Configure' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Replay last input' }));
    expect(action).toHaveBeenCalledWith(FLOW_ACTION.RETRY, { nodeKey: 'ci' });
    await user.click(screen.getByRole('button', { name: 'Retry pipeline #7' }));
    expect(actionAsync).toHaveBeenCalledWith(FLOW_ACTION.RETRIGGER_PIPELINE, { nodeKey: 'ci' });
  });

  it('shows an honest empty failed state when no pipeline was recorded', () => {
    renderPipeline({ node: makeNode({ status: FLOW_STATUS.FAILED }) });
    expect(screen.getByText('No current pipeline result is available.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Re-run CI gate' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Retry pipeline #7' })).not.toBeInTheDocument();
  });

  it('uses the panel-specific action-error retry label', async () => {
    const user = userEvent.setup();
    const { retryAction } = renderPipeline({
      node: makeNode({ status: FLOW_STATUS.DONE, output: successOutput }),
      actionError: new Error('Host rejected the retry'),
    });
    expect(screen.getByText('Action failed')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Retry last action' }));
    expect(retryAction).toHaveBeenCalledTimes(1);
  });

  it('does not show a stale green result or retrigger after a failed re-check', () => {
    renderPipeline({
      node: makeNode({ status: FLOW_STATUS.FAILED, output: successOutput }),
      events: [failureEvent('Pipeline run failed before publishing a new result')],
    });

    expect(screen.queryByText(/Pipeline #7 is green/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Retry pipeline #7' })).not.toBeInTheDocument();
    expect(screen.getByText('Pipeline run failed before publishing a new result')).toBeInTheDocument();
  });

  it.each(['canceled', 'running'])('does not offer retrigger for a %s pipeline', status => {
    renderPipeline({
      node: makeNode({
        status: FLOW_STATUS.FAILED,
        output: { pipelineId: 7, status, fixes: 0, timedOut: status === 'running' },
      }),
    });
    expect(screen.queryByRole('button', { name: 'Retry pipeline #7' })).not.toBeInTheDocument();
  });

  it('receives a successful host retry without faking node success or repeating it', async () => {
    const user = userEvent.setup();
    const { actionAsync, rerenderPipeline } = renderPipeline({
      node: makeNode({ status: FLOW_STATUS.FAILED, output: failedOutput }),
    });

    await user.click(screen.getByRole('tab', { name: 'Usage' }));
    await user.click(screen.getByRole('button', { name: 'Retry pipeline #7' }));

    expect(await screen.findByText('Retry requested for pipeline #7.')).toBeInTheDocument();
    expect(actionAsync).toHaveBeenCalledWith(FLOW_ACTION.RETRIGGER_PIPELINE, { nodeKey: 'ci' });
    expect(screen.queryByRole('button', { name: 'Retry pipeline #7' })).not.toBeInTheDocument();
    expect(screen.queryByText(/Pipeline #7 is green/)).not.toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Result' })).toHaveAttribute('aria-selected', 'true');

    rerenderPipeline({
      node: makeNode({
        status: FLOW_STATUS.FAILED,
        output: { ...failedOutput, pipelineId: 8 },
      }),
    });
    expect(screen.queryByText('Retry requested for pipeline #7.')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Retry pipeline #8' })).toBeInTheDocument();
  });

  it('renders Watch Mode timeout nuance on a done-not-green gate', () => {
    renderPipeline({
      node: makeNode({
        status: FLOW_STATUS.DONE,
        output: {
          pipelineId: null,
          status: 'unknown',
          fixes: 0,
          watchOnly: true,
          timedOut: true,
        },
      }),
    });

    expect(
      screen.getByText('No pipeline was observed before the timeout — Watch Mode recorded the gate and continued.')
    ).toBeInTheDocument();
    expect(screen.queryByText(/Pipeline #—/)).not.toBeInTheDocument();
  });

  it('renders an MR-state release without an observed pipeline as the honest absence', () => {
    renderPipeline({
      node: makeNode({
        status: FLOW_STATUS.DONE,
        output: {
          pipelineId: null,
          status: 'unknown',
          fixes: 0,
          mrState: 'merged',
        },
      }),
    });

    expect(screen.getByText('No pipeline was observed during this gate run.')).toBeInTheDocument();
    expect(
      screen.getByText('The MR merged before any pipeline was observed — the gate continued without a CI result.')
    ).toBeInTheDocument();
    expect(screen.queryByText(/Pipeline #—/)).not.toBeInTheDocument();
  });

  it('renders skipped as not applicable with no actions', () => {
    renderPipeline({ node: makeNode({ status: FLOW_STATUS.SKIPPED }) });
    expect(screen.getByRole('heading', { name: 'CI gate skipped' })).toBeInTheDocument();
    expect(
      screen.getByText('This flow did not use the CI gate for this branch. No pipeline result or run actions apply.')
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Run CI gate' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Configure' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Cancel gate' })).not.toBeInTheDocument();
  });

  it('switches to Usage and returns to Result after a successful re-run', async () => {
    const user = userEvent.setup();
    const { actionAsync } = renderPipeline({
      node: makeNode({ status: FLOW_STATUS.DONE, output: { ...successOutput, branchName: 'feature/external' } }),
    });

    await user.click(screen.getByRole('tab', { name: 'Usage' }));
    expect(screen.getByText('No usage recorded yet.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Re-run CI gate' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Run gate on branch' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(actionAsync).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('tab', { name: 'Result' })).toHaveAttribute('aria-selected', 'true');
  });

  it('saves Watch Mode without asking for a zero fix budget', async () => {
    const user = userEvent.setup();
    const { actionAsync } = renderPipeline({
      node: makeNode({ status: FLOW_STATUS.DONE, output: successOutput }),
    });

    await user.click(screen.getByRole('button', { name: 'Configure' }));
    const dialog = await screen.findByRole('dialog');
    await user.clear(within(dialog).getByRole('spinbutton', { name: 'Max fix attempts' }));
    await user.type(within(dialog).getByRole('spinbutton', { name: 'Max fix attempts' }), '5');
    await user.type(within(dialog).getByRole('textbox', { name: 'Fix-run prompt body' }), 'Fix the failing CI jobs.');
    await user.click(within(dialog).getByRole('switch', { name: 'Watch Mode' }));
    expect(within(dialog).queryByRole('spinbutton', { name: 'Max fix attempts' })).not.toBeInTheDocument();
    expect(within(dialog).queryByRole('textbox', { name: 'Fix-run prompt body' })).not.toBeInTheDocument();
    await user.clear(within(dialog).getByRole('spinbutton', { name: 'Poll interval (seconds)' }));
    await user.type(within(dialog).getByRole('spinbutton', { name: 'Poll interval (seconds)' }), '5');
    await user.click(within(dialog).getByRole('switch', { name: 'Play manual jobs' }));
    expect(within(dialog).getByRole('switch', { name: 'Start missing pipelines' })).toBeChecked();
    await user.click(within(dialog).getByRole('button', { name: 'Save config' }));

    await waitFor(() =>
      expect(actionAsync).toHaveBeenCalledWith(FLOW_ACTION.SET_NODE_CONFIG, {
        nodeKey: 'ci',
        config: {
          fix_prompt_body: 'Fix the failing CI jobs.',
          max_fix_attempts: 0,
          poll_interval_sec: 5,
          play_manual_jobs: false,
          auto_trigger_pipeline: true,
          gate_timeout_min: 80,
        },
      })
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('restores fix settings when Watch Mode is turned off', async () => {
    const user = userEvent.setup();
    renderPipeline({
      node: makeNode({
        status: FLOW_STATUS.DONE,
        output: successOutput,
        config: {
          max_fix_attempts: 0,
          poll_interval_sec: 20,
          play_manual_jobs: true,
          auto_trigger_pipeline: true,
          gate_timeout_min: 80,
          fix_prompt_body: 'Saved fix instructions',
        },
      }),
    });

    await user.click(screen.getByRole('button', { name: 'Configure' }));
    const dialog = await screen.findByRole('dialog');
    const watchMode = within(dialog).getByRole('switch', { name: 'Watch Mode' });
    expect(watchMode).toBeChecked();
    expect(within(dialog).queryByRole('spinbutton', { name: 'Max fix attempts' })).not.toBeInTheDocument();
    await user.click(watchMode);
    expect(within(dialog).getByRole('spinbutton', { name: 'Max fix attempts' })).toHaveValue(3);
    expect(within(dialog).getByRole('textbox', { name: 'Fix-run prompt body' })).toHaveValue('Saved fix instructions');
  });

  it('keeps config errors inline and does not submit invalid values', async () => {
    const user = userEvent.setup();
    const { actionAsync } = renderPipeline();

    await user.click(screen.getByRole('button', { name: 'Configure' }));
    const dialog = await screen.findByRole('dialog');
    await user.clear(within(dialog).getByRole('spinbutton', { name: 'Poll interval (seconds)' }));
    await user.click(within(dialog).getByRole('button', { name: 'Save config' }));

    expect(await within(dialog).findByText('Enter a whole number of 1 or more.')).toBeInTheDocument();
    expect(actionAsync).not.toHaveBeenCalled();
  });

  it('keeps the config dialog open on a server error', async () => {
    const user = userEvent.setup();
    const actionAsync = vi.fn(async () => {
      throw new Error('Config rejected');
    });
    renderPipeline({ actionAsync });

    await user.click(screen.getByRole('button', { name: 'Configure' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Save config' }));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Config rejected');
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('disables config fields while the snapshot save is pending', async () => {
    const user = userEvent.setup();
    let resolveSave: ((value: unknown) => void) | undefined;
    const actionAsync = vi.fn(
      () =>
        new Promise<unknown>(resolve => {
          resolveSave = resolve;
        })
    );
    renderPipeline({ actionAsync });

    await user.click(screen.getByRole('button', { name: 'Configure' }));
    const dialog = await screen.findByRole('dialog');
    const pollInterval = within(dialog).getByRole('spinbutton', { name: 'Poll interval (seconds)' });
    await user.click(within(dialog).getByRole('button', { name: 'Save config' }));

    expect(pollInterval).toBeDisabled();
    const form = pollInterval.closest('form');
    if (!form) throw new Error('Pipeline config input is not inside a form');
    expect(form).toHaveAttribute('aria-busy', 'true');
    if (!resolveSave) throw new Error('Config save promise was not created');
    resolveSave({});

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('keeps a rejected run action in the open input dialog with run-specific copy', async () => {
    const user = userEvent.setup();
    const actionAsync = vi.fn(async () => {
      throw new Error('No merge request to run');
    });
    renderPipeline({ actionAsync });

    await user.click(screen.getByRole('button', { name: 'Run CI gate' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Run CI gate' }));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Unable to run the CI gate');
    expect(within(dialog).getByRole('alert')).toHaveTextContent('No merge request to run');
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('submits through standard form semantics', async () => {
    const user = userEvent.setup();
    const actionAsync = vi.fn<(a: string, b?: ActionPayload) => Promise<unknown>>().mockResolvedValue({});
    renderPipeline({ actionAsync });

    await user.click(screen.getByRole('button', { name: 'Run CI gate' }));
    const dialog = await screen.findByRole('dialog');
    const branch = within(dialog).getByRole('textbox', { name: 'Branch with an open MR' });
    const form = branch.closest('form');
    if (!form) throw new Error('Pipeline input is not inside a form');
    fireEvent.submit(form);
    await waitFor(() => expect(actionAsync).toHaveBeenCalledTimes(1));
  });
});
