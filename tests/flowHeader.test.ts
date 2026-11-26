import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { FLOW_STATUS } from '@/constants/flow';
import { RUN_MODE } from '@/constants/execution';
import type { BranchRow, FlowData, Node } from '@/types/flow';
import {
  DEFAULT_FLOW_STATUS_BADGE_CLASS,
  FLOW_STATUS_BADGE_CLASS,
} from '@/components/flows/components/flowHeader/constants/flowHeader';
import FlowHeaderPullRequest from '@/components/flows/components/flowHeader/components/FlowHeaderPullRequest';
import FlowHeaderRunActions from '@/components/flows/components/flowHeader/components/FlowHeaderRunActions';
import FlowHeaderRunMetadata from '@/components/flows/components/flowHeader/components/FlowHeaderRunMetadata';
import FlowHeaderStatusBadge from '@/components/flows/components/flowHeader/components/FlowHeaderStatusBadge';
import FlowHeaderTaskIdentity from '@/components/flows/components/flowHeader/components/FlowHeaderTaskIdentity';

const nodeFixture = (overrides: Partial<Node> = {}): Node => ({
  id: 'node-1',
  nodeKey: 'build',
  type: 'build',
  status: FLOW_STATUS.PENDING,
  artifacts: [],
  ...overrides,
});

const taskFixture: FlowData['task'] = {
  key: 'DEMO-1',
  summary: 'Demo summary',
  status: 'Backlog',
  issueType: 'Story',
  priority: 'High',
  prdText: '',
  figmaUrls: [],
  externalUrl: '',
};

const flowFixture = (overrides: Partial<FlowData> = {}): FlowData => ({
  id: 'flow-1',
  name: 'Demo flow',
  status: FLOW_STATUS.ACTIVE,
  task: taskFixture,
  nodes: [],
  ...overrides,
});

const branchFixture = (overrides: Partial<BranchRow> = {}): BranchRow => ({
  id: 'branch-1',
  flowId: 'flow-1',
  name: 'feature',
  status: FLOW_STATUS.DONE,
  mrUrl: 'https://example.test/branch-mr',
  mrIid: 34,
  order: 0,
  ...overrides,
});

describe('FlowHeaderTaskIdentity', () => {
  it('renders the task identity and uses the summary as the title', () => {
    const html = renderToStaticMarkup(createElement(FlowHeaderTaskIdentity, { flow: flowFixture() }));

    expect(html).toContain('DEMO-1');
    expect(html).toContain('Backlog');
    expect(html).toContain('Demo summary');
  });

  it('falls back to the flow name when the summary is blank', () => {
    const flow = flowFixture({
      name: 'Fallback title',
      task: { ...taskFixture, summary: '   ' },
    });
    const html = renderToStaticMarkup(createElement(FlowHeaderTaskIdentity, { flow }));

    expect(html).toContain('Fallback title');
  });
});

describe('FlowHeaderStatusBadge', () => {
  it('marks active, running, and building statuses as live', () => {
    for (const status of [FLOW_STATUS.ACTIVE, FLOW_STATUS.RUNNING, FLOW_STATUS.BUILDING]) {
      const html = renderToStaticMarkup(createElement(FlowHeaderStatusBadge, { status }));

      expect(html).toContain('motion-safe:animate-pulse');
    }
  });

  it('uses the active-run label and info tone for an active flow', () => {
    const html = renderToStaticMarkup(
      createElement(FlowHeaderStatusBadge, { status: FLOW_STATUS.ACTIVE }),
    );

    expect(html).toContain('Active run');
    expect(html).toContain('Flow status: active');
    expect(html).toContain(FLOW_STATUS_BADGE_CLASS[FLOW_STATUS.ACTIVE]);
  });

  it('humanizes unknown statuses and uses the muted badge fallback', () => {
    const html = renderToStaticMarkup(createElement(FlowHeaderStatusBadge, { status: 'custom_state' }));

    expect(html).toContain('Custom state');
    expect(html).toContain('Flow status: custom state');
    expect(html).toContain(DEFAULT_FLOW_STATUS_BADGE_CLASS);
    expect(html).not.toContain('motion-safe:animate-pulse');
  });
});

describe('FlowHeaderRunMetadata', () => {
  it('defaults a missing execution mode to the cloud presentation', () => {
    const html = renderToStaticMarkup(
      createElement(FlowHeaderRunMetadata, { flow: flowFixture({ executionMode: undefined }) }),
    );

    expect(html).toContain('Cloud run');
    expect(html).toContain('Cloud');
  });

  it('renders local and dry-run labels', () => {
    const localHtml = renderToStaticMarkup(
      createElement(FlowHeaderRunMetadata, { flow: flowFixture({ executionMode: RUN_MODE.LOCAL }) }),
    );
    const dryRunHtml = renderToStaticMarkup(
      createElement(FlowHeaderRunMetadata, { flow: flowFixture({ executionMode: RUN_MODE.DRY_RUN }) }),
    );

    expect(localHtml).toContain('Local run');
    expect(localHtml).toContain('Local');
    expect(dryRunHtml).toContain('Dry run');
    expect(dryRunHtml).toContain('Dry');
  });
});

describe('FlowHeaderRunActions', () => {
  it('renders no actions without a running node or Figma URL', () => {
    const html = renderToStaticMarkup(
      createElement(FlowHeaderRunActions, {
        flow: flowFixture(),
        onStopRun: () => undefined,
        stopPending: false,
      }),
    );

    expect(html).toBe('');
  });

  it('offers stop only while a node is running', () => {
    const flow = flowFixture({ nodes: [nodeFixture({ status: FLOW_STATUS.RUNNING })] });
    const html = renderToStaticMarkup(
      createElement(FlowHeaderRunActions, { flow, onStopRun: () => undefined, stopPending: false }),
    );

    expect(html).toContain('Stop active run');
  });

  it('links to the first Figma URL', () => {
    const flow = flowFixture({
      task: { ...taskFixture, figmaUrls: ['https://example.test/figma'] },
    });
    const html = renderToStaticMarkup(
      createElement(FlowHeaderRunActions, { flow, onStopRun: () => undefined, stopPending: false }),
    );

    expect(html).toContain('Open Figma');
    expect(html).toContain('href="https://example.test/figma"');
  });
});

describe('FlowHeaderPullRequest', () => {
  it('renders nothing when the flow has no MR', () => {
    const html = renderToStaticMarkup(createElement(FlowHeaderPullRequest, { flow: flowFixture() }));

    expect(html).toBe('');
  });

  it('uses the flow MR before a branch MR', () => {
    const flow = flowFixture({
      mrUrl: 'https://example.test/flow-mr',
      mrIid: 12,
      branches: [branchFixture()],
    });
    const html = renderToStaticMarkup(createElement(FlowHeaderPullRequest, { flow }));

    expect(html).toContain('href="https://example.test/flow-mr"');
    expect(html).toContain('Open pull request #12');
    expect(html).toContain('MR #12');
  });

  it('keeps a branch MR URL paired with that same branch IID', () => {
    const flow = flowFixture({ mrIid: 99, branches: [branchFixture()] });
    const html = renderToStaticMarkup(createElement(FlowHeaderPullRequest, { flow }));

    expect(html).toContain('href="https://example.test/branch-mr"');
    expect(html).toContain('Open pull request #34');
    expect(html).toContain('MR #34');
    expect(html).not.toContain('#99');
  });

  it('uses generic copy when the MR has no IID', () => {
    const flow = flowFixture({ mrUrl: 'https://example.test/flow-mr' });
    const html = renderToStaticMarkup(createElement(FlowHeaderPullRequest, { flow }));

    expect(html).toContain('Open pull request');
    expect(html).toContain('Open PR');
  });
});
