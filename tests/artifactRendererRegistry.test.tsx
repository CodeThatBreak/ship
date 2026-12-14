// @vitest-environment jsdom

import '@/tests/setupDom';
import { render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { describe, expect, it } from 'vitest';

import {
  artifactRenderers,
  fallbackArtifactRenderer,
  rendererForKind,
} from '@/components/flows/panels/artifacts/artifactRenderers';
import { ARTIFACT_META } from '@/components/flows/panels/artifacts/constants/artifactMeta';
import type { ArtifactPayload } from '@/components/flows/panels/artifacts/types/artifactPayload';
import { GenericDeclarativePanel } from '@/components/flows/panels/components/node/GenericDeclarativePanel';
import PipelineView from '@/components/flows/panels/views/components/pipelineView/PipelineView';
import { NodePanelContext, type NodePanelContextValue } from '@/components/flows/panels/context';
import { resolveNodePanel } from '@/components/flows/panels/panelFactory';
import { FLOW_STATUS } from '@/constants/flow';
import { queryKeys } from '@/constants/queryKeys';
import type { Artifact, FlowData, Node } from '@/types/flow';

/**
 * Task 01 — rendering keys off artifact `kind`, never the node's kind. The
 * registry test pins the built-in kinds; the component tests render an
 * unknown declarative node's panel and assert both its markdown and diff
 * artifacts come through the registry (and no "isn't supported yet" fallback).
 */
const mdArtifact: Artifact = {
  id: 'art-md',
  kind: 'markdown',
  version: 1,
  status: 'done',
  createdAt: '2026-11-21T00:00:00.000Z',
};
const diffArtifact: Artifact = {
  id: 'art-diff',
  kind: 'diff',
  version: 1,
  status: 'done',
  createdAt: '2026-11-21T00:00:00.000Z',
};

const node: Node = {
  id: 'node-1',
  nodeKey: 'custom',
  type: 'custom_def_key',
  kind: 'custom_kind',
  status: 'awaiting_approval',
  capabilities: { panelTitle: 'Changelog bot', refinable: true },
  config: { prompt: 'Summarize the release', model: 'claude-sonnet-4' },
  artifacts: [mdArtifact, diffArtifact],
};

const flow: FlowData = {
  id: 'flow-1',
  name: 'Release changelog',
  status: 'running',
  nodes: [node],
  task: {
    key: 'REL-1',
    summary: 'Changelog',
    status: 'done',
    issueType: 'task',
    priority: 'medium',
    externalUrl: '',
  },
};

const panelContext = (panelNode: Node, panelFlow: FlowData = flow): NodePanelContextValue => ({
  flow: panelFlow,
  node: panelNode,
  action: () => undefined,
  actionAsync: async () => undefined,
  actionPending: false,
  actionError: null,
  resetAction: () => undefined,
  retryAction: () => undefined,
  events: [],
  model: '',
  modelChoice: null,
  setModelChoice: () => undefined,
});

const renderPanel = (seed: (q: QueryClient) => void, nodeOverride: Partial<Node> = {}) => {
  const panelNode: Node = { ...node, ...nodeOverride };
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  seed(queryClient);
  return render(
    <QueryClientProvider client={queryClient}>
      <NodePanelContext.Provider value={panelContext(panelNode)}>
        <GenericDeclarativePanel />
      </NodePanelContext.Provider>
    </QueryClientProvider>
  );
};

describe('artifact renderer registry', () => {
  it('pins the eleven built-in kinds and the <pre> fallback', () => {
    expect(Object.keys(artifactRenderers).sort()).toEqual([
      'diff',
      'failed_output',
      'fix',
      'json',
      'markdown',
      'pipeline',
      'plan',
      'resolve',
      'review',
      'transcript',
      'usage',
    ]);
    expect(rendererForKind('markdown')).toBe(artifactRenderers.markdown);
    expect(rendererForKind('json')).toBe(artifactRenderers.json);
    expect(rendererForKind('diff')).toBe(artifactRenderers.diff);
    expect(rendererForKind('plan')).toBe(artifactRenderers.plan);
    expect(rendererForKind('usage')).toBe(artifactRenderers.usage);
    expect(rendererForKind('transcript')).toBe(artifactRenderers.transcript);
    expect(rendererForKind('pipeline')).toBe(artifactRenderers.pipeline);
    expect(rendererForKind('review')).toBe(artifactRenderers.review);
    expect(rendererForKind('resolve')).toBe(artifactRenderers.resolve);
    expect(rendererForKind('failed_output')).toBe(artifactRenderers.failed_output);
    expect(rendererForKind('fix')).toBe(artifactRenderers.fix);
    // an unregistered kind still renders — via the existing <pre> fallback
    expect(rendererForKind('something_new')).toBe(fallbackArtifactRenderer);
  });

  it('resolves the generic panel as the fallback for an unknown declarative kind', () => {
    const workspace = resolveNodePanel(node);
    expect(workspace.panel).toBe(GenericDeclarativePanel);
    // the chat rail is capability-driven, so it survives the fallback resolution
    expect(workspace.chat).not.toBeNull();
  });
});

describe('generic declarative panel', () => {
  it('renders a markdown and a diff artifact by kind, with no fallback text', () => {
    renderPanel(queryClient => {
      queryClient.setQueryData(queryKeys.artifacts.detail(mdArtifact.id), {
        content: '# Changelog\nhello-md',
        meta: {},
      });
      queryClient.setQueryData(queryKeys.artifacts.detail(diffArtifact.id), {
        content: 'diff --git a/x.txt b/x.txt\n--- a/x.txt\n+++ b/x.txt\n@@ -1 +1 @@\n-old\n+new',
        meta: {},
      });
    });

    // the markdown renderer (not a <pre>) produced the heading
    expect(screen.getByRole('heading', { name: 'Changelog' })).toBeInTheDocument();
    expect(screen.getByText('hello-md')).toBeInTheDocument();
    // the diff renderer produced the per-file view
    expect(screen.getAllByText(/x\.txt/).length).toBeGreaterThan(0);
    // header + approval affordance come from capabilities / status
    expect(screen.getByRole('heading', { name: 'Changelog bot' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Approve' })).toBeInTheDocument();
    // no "isn't supported yet" branch, no empty state
    expect(screen.queryByText(/supported yet/)).not.toBeInTheDocument();
    expect(screen.queryByText('No output yet.')).not.toBeInTheDocument();
  });
});

describe('usage artifact renderer (task 21)', () => {
  it("renders the run's model, token split and cost from the stored payload", () => {
    const usageArtifact: Artifact = {
      id: 'art-usage',
      kind: 'usage',
      version: 1,
      status: 'draft',
      createdAt: '2026-11-21T00:00:00.000Z',
    };
    const { container } = renderPanel(
      queryClient => {
        queryClient.setQueryData(queryKeys.artifacts.detail(usageArtifact.id), {
          content: JSON.stringify({
            model: 'claude-sonnet-4',
            inputTokens: 1500,
            outputTokens: 300,
            cacheReadTokens: 800,
            cacheWriteTokens: 400,
            costCents: 12,
            estimated: true,
            durationMs: 42000,
          }),
        });
      },
      { artifacts: [usageArtifact] }
    );

    // the usage renderer (not the <pre> fallback) produced the structured view
    const heading = screen.getByRole('heading', { name: 'Run usage' });
    const section = heading.closest('section');
    if (!section) throw new Error('Usage renderer did not render a <section>');
    // the model pill (the panel's config summary also shows the model — scope to the card)
    expect(within(section).getByText('claude-sonnet-4')).toBeInTheDocument();
    expect(screen.getByText('2k')).toBeInTheDocument(); // total (1800 tokens)
    expect(screen.getByText('1k')).toBeInTheDocument(); // cache read + write (800 + 400)
    // uncached input (1500 − 1200) and output both round to 300
    expect(screen.getAllByText('300')).toHaveLength(2);
    expect(screen.getByText('$0.12')).toBeInTheDocument(); // formatCostCents(12)
    expect(screen.getByText('Estimated cost')).toBeInTheDocument();
    expect(screen.getByText(/estimated from list prices/)).toBeInTheDocument();
    expect(screen.getByText('42s')).toBeInTheDocument();
    // whole-percent shares: cache 1200/1800 → ~67%
    expect(screen.getByText('~67%')).toBeInTheDocument();
    // the structured renderer produced the view — not the raw-body fallback
    expect(container.querySelector('pre')).not.toBeInTheDocument();
  });

  it('falls back to the raw body when the content is not a usage payload', () => {
    const usageArtifact: Artifact = {
      id: 'art-usage-bad',
      kind: 'usage',
      version: 1,
      status: 'draft',
      createdAt: '2026-11-21T00:00:00.000Z',
    };
    renderPanel(
      queryClient => {
        queryClient.setQueryData(queryKeys.artifacts.detail(usageArtifact.id), {
          content: 'not json',
        });
      },
      { artifacts: [usageArtifact] }
    );

    expect(screen.getByText('not json')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Run usage' })).not.toBeInTheDocument();
  });
});

describe('transcript artifact renderer (task 22)', () => {
  const transcriptArtifact: Artifact = {
    id: 'art-transcript',
    kind: 'transcript',
    version: 1,
    status: 'draft',
    createdAt: '2026-11-21T00:00:00.000Z',
  };

  const renderTranscript = (detail: Record<string, unknown>) =>
    renderPanel(
      queryClient => {
        queryClient.setQueryData(queryKeys.artifacts.detail(transcriptArtifact.id), detail);
      },
      { artifacts: [transcriptArtifact] }
    );

  it('renders the capped call timeline with names, summaries and durations', () => {
    const { container } = renderTranscript({
      content: JSON.stringify({
        calls: [
          { name: 'Bash', status: 'completed', durationMs: 1200, summary: '{"command":"npm test"}' },
          { name: 'create_change_request', status: 'failed', summary: '{"branch":"changelog/x"}' },
        ],
        totalCalls: 2,
        truncated: false,
      }),
    });

    // the structured renderer produced the view — not the raw-body fallback
    expect(container.querySelector('pre')).not.toBeInTheDocument();
    expect(screen.getByText(/Tool transcript/)).toBeInTheDocument();
    expect(screen.getByText(/2 calls/)).toBeInTheDocument();
    expect(screen.getByText('Ran Bash')).toBeInTheDocument();
    // the summary rides both the collapsed row and the collapsible body
    expect(screen.getAllByText('{"command":"npm test"}').length).toBeGreaterThan(0);
    expect(screen.getByText('1s')).toBeInTheDocument();
    // the failed call marks the timeline row
    expect(screen.getByText('Failed create_change_request')).toBeInTheDocument();
  });

  it('notes the cap when the log was truncated', () => {
    renderTranscript({
      content: JSON.stringify({
        calls: [{ name: 'Bash', status: 'completed' }],
        totalCalls: 62,
        truncated: true,
      }),
    });

    expect(screen.getByText(/showing the first 1 of 62 calls/)).toBeInTheDocument();
  });

  it('falls back to the raw body when the content is not a transcript payload', () => {
    renderTranscript({ content: 'not json' });

    expect(screen.getByText('not json')).toBeInTheDocument();
    expect(screen.queryByText(/Tool transcript/)).not.toBeInTheDocument();
  });
});

describe('pipeline artifact renderer (task 18)', () => {
  const pipelineArtifact: Artifact = {
    id: 'art-pipeline',
    kind: 'pipeline',
    version: 1,
    status: 'done',
    createdAt: '2026-11-21T00:00:00.000Z',
  };

  const renderPipeline = (detail: Record<string, unknown>) =>
    renderPanel(
      queryClient => {
        queryClient.setQueryData(queryKeys.artifacts.detail(pipelineArtifact.id), detail);
      },
      { artifacts: [pipelineArtifact] }
    );

  it('renders the status badge, the job list and the fix-run ledger from the snapshot', () => {
    const { container } = renderPipeline({
      content: JSON.stringify({
        status: 'failed',
        pipelineId: 42,
        fixes: 2,
        jobs: [
          { id: 101, name: 'rspec', status: 'failed', manual: false },
          { id: 102, name: 'deploy', status: 'manual', manual: true },
        ],
        fixRuns: [
          { attempt: 1, summary: 'bumped the flaky timeout' },
          { attempt: 2, summary: 'pinned the lockfile' },
        ],
      }),
      meta: { nodeKey: 'ci' },
    });

    // the structured renderer produced the view — not the raw-body fallback
    expect(container.querySelector('pre')).not.toBeInTheDocument();
    // the status badge names the watched pipeline and its status
    expect(screen.getByText(/Pipeline #42 · failed/)).toBeInTheDocument();
    // the job snapshot with the manual-play marker (marker badge + the job's own status badge)
    expect(screen.getByText(/Jobs/)).toBeInTheDocument();
    expect(screen.getByText('rspec')).toBeInTheDocument();
    expect(screen.getByText('deploy')).toBeInTheDocument();
    expect(screen.getAllByText('manual')).toHaveLength(2);
    // the fix-run ledger the gate spent
    expect(screen.getByText(/Fix runs/)).toBeInTheDocument();
    expect(screen.getByText('bumped the flaky timeout')).toBeInTheDocument();
    expect(screen.getByText('pinned the lockfile')).toBeInTheDocument();
    // the retrigger affordance rides the panel dispatcher to the recorded node
    expect(screen.getByRole('button', { name: 'Retrigger pipeline' })).toBeInTheDocument();
  });

  it('renders the green banner for a success snapshot and no retrigger', () => {
    const { container } = renderPipeline({
      content: JSON.stringify({ status: 'success', pipelineId: 7, fixes: 2, jobs: [], fixRuns: [] }),
    });

    expect(screen.getByText('Pipeline #7 is green after 2 fix runs.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Retrigger pipeline' })).not.toBeInTheDocument();
    expect(container.querySelector('pre')).not.toBeInTheDocument();
  });

  it("offers no retrigger without the snapshot's node key", () => {
    renderPipeline({
      content: JSON.stringify({ status: 'failed', pipelineId: 42, fixes: 1, jobs: [], fixRuns: [] }),
    });

    expect(screen.getByText(/Pipeline #42 · failed/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Retrigger pipeline' })).not.toBeInTheDocument();
  });

  it('falls back to the raw body when the content is not a pipeline snapshot', () => {
    renderPipeline({ content: 'not json' });

    expect(screen.getByText('not json')).toBeInTheDocument();
    expect(screen.queryByText(/Pipeline #/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Retrigger pipeline' })).not.toBeInTheDocument();
  });
});

describe('review artifact renderer (task 19)', () => {
  const reviewArtifact: Artifact = {
    id: 'art-review',
    kind: 'review',
    version: 1,
    status: 'done',
    createdAt: '2026-11-21T00:00:00.000Z',
  };

  const renderReview = (detail: Record<string, unknown>) =>
    renderPanel(
      queryClient => {
        queryClient.setQueryData(queryKeys.artifacts.detail(reviewArtifact.id), detail);
      },
      { artifacts: [reviewArtifact] }
    );

  it('renders the published comment threads through the shared ThreadList', () => {
    const { container } = renderReview({
      content: JSON.stringify({
        comments: [
          { file: 'src/a.ts', line: 12, body: 'Unused variable.' },
          { body: 'Overall the error handling is thin.' },
        ],
      }),
      meta: { posted: 2, mrIid: 21, review_verdict: 'approve' },
    });

    // the structured renderer produced the view — not the raw-body fallback
    expect(container.querySelector('pre')).not.toBeInTheDocument();
    expect(screen.getByText(/Discussion threads/)).toBeInTheDocument();
    expect(screen.getByText('2 open')).toBeInTheDocument();
    expect(screen.getByText('Unused variable.')).toBeInTheDocument();
    expect(screen.getByText('Overall the error handling is thin.')).toBeInTheDocument();
    // the file:line projection rides the note header
    expect(screen.getByText(/src\/a\.ts:12/)).toBeInTheDocument();
    // the verdict badge (the meta projection)
    expect(screen.getByText(/approve · 2 posted/)).toBeInTheDocument();
  });

  it('falls back to the raw body when the content is not a review payload', () => {
    renderReview({ content: 'not json' });

    expect(screen.getByText('not json')).toBeInTheDocument();
    expect(screen.queryByText(/Discussion threads/)).not.toBeInTheDocument();
  });
});

describe('resolve artifact renderer (task 19)', () => {
  const resolveArtifact: Artifact = {
    id: 'art-resolve',
    kind: 'resolve',
    version: 1,
    status: 'done',
    createdAt: '2026-11-21T00:00:00.000Z',
  };

  const renderResolve = (detail: Record<string, unknown>) =>
    renderPanel(
      queryClient => {
        queryClient.setQueryData(queryKeys.artifacts.detail(resolveArtifact.id), detail);
      },
      { artifacts: [resolveArtifact] }
    );

  it('renders the summary and the per-comment decision ledger from the meta', () => {
    const { container } = renderResolve({
      content: 'Fixed the two open threads.',
      meta: {
        summary: 'Fixed the two open threads.',
        decisions: [
          { id: 'gl_1', action: 'fixed', resolve: true, reply: 'Extracted the helper.' },
          { id: 'gl_2', action: 'wontfix', resolve: false, note: 'intentional' },
        ],
      },
    });

    // the structured renderer produced the view — not the raw-body fallback
    expect(container.querySelector('pre')).not.toBeInTheDocument();
    expect(screen.getByText('Fixed the two open threads.')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Comment decisions' })).toBeInTheDocument();
    expect(screen.getByText('gl_1')).toBeInTheDocument();
    expect(screen.getByText('fixed')).toBeInTheDocument();
    expect(screen.getByText('"Extracted the helper."')).toBeInTheDocument();
    expect(screen.getByText('wontfix')).toBeInTheDocument();
    expect(screen.getByText('thread stays open')).toBeInTheDocument();
    expect(screen.getByText('intentional')).toBeInTheDocument();
  });

  it('falls back to the raw body when the meta carries no ledger', () => {
    renderResolve({ content: 'plain run notes', meta: {} });

    expect(screen.getByText('plain run notes')).toBeInTheDocument();
    expect(screen.queryByText('Comment decisions')).not.toBeInTheDocument();
  });
});

describe('failed_output artifact renderer (task 20)', () => {
  const failedArtifact: Artifact = {
    id: 'art-failed',
    kind: 'failed_output',
    version: 1,
    status: 'draft',
    createdAt: '2026-11-21T00:00:00.000Z',
  };

  const renderFailed = (detail: Record<string, unknown>) =>
    renderPanel(
      queryClient => {
        queryClient.setQueryData(queryKeys.artifacts.detail(failedArtifact.id), detail);
      },
      { artifacts: [failedArtifact] }
    );

  it('renders the schema violations and the raw response head from the stored payload', () => {
    renderFailed({
      content: '{"cost": "free", "note": "here is your estimate"',
      meta: {
        code: 'schema_mismatch',
        budget: 2,
        issues: [
          { path: 'cost', message: 'Invalid input: expected number, received string' },
          { path: '', message: 'unterminated JSON text' },
        ],
      },
    });

    // the structured renderer produced the view — not the raw-body fallback
    expect(screen.getByText(/Failed output/)).toBeInTheDocument();
    expect(screen.getByText('schema_mismatch')).toBeInTheDocument();
    expect(screen.getByText('2 feedback retries spent')).toBeInTheDocument();
    expect(screen.getByText('cost')).toBeInTheDocument();
    expect(screen.getByText('Invalid input: expected number, received string')).toBeInTheDocument();
    expect(screen.getByText('root')).toBeInTheDocument();
    expect(screen.getByText('unterminated JSON text')).toBeInTheDocument();
    // the raw response head the run actually produced
    expect(screen.getByText('{"cost": "free", "note": "here is your estimate"')).toBeInTheDocument();
  });

  it('falls back to the raw body when the meta carries no violations ledger', () => {
    renderFailed({ content: 'the raw bad response', meta: {} });

    expect(screen.getByText('the raw bad response')).toBeInTheDocument();
    expect(screen.queryByText(/Failed output/)).not.toBeInTheDocument();
  });
});

describe('dry-run artifact provenance badge (task 23)', () => {
  const dryRunMeta = (): Record<string, unknown> => ({ [ARTIFACT_META.DRY_RUN]: true });
  // through the registry dispatch point — the only place the wrapper applies
  const renderKind = (kind: string, detail: ArtifactPayload) => {
    const Renderer = rendererForKind(kind);
    return render(<Renderer artifact={detail} />);
  };
  const diffContent = 'diff --git a/x.txt b/x.txt\n--- a/x.txt\n+++ b/x.txt\n@@ -1 +1 @@\n-old\n+new';
  const pipelineContent = JSON.stringify({ status: 'failed', pipelineId: 42, fixes: 1, jobs: [], fixRuns: [] });

  it('frames a dry-run markdown artifact under the provenance badge', () => {
    renderKind('markdown', { content: '# Changelog\nhello-md', meta: dryRunMeta() });

    expect(screen.getByText(/Dry run\. Simulated output/)).toBeInTheDocument();
    // the markdown renderer still produced the heading under the wrapper
    expect(screen.getByRole('heading', { name: 'Changelog' })).toBeInTheDocument();
    expect(screen.getByText('hello-md')).toBeInTheDocument();
  });

  it('frames a dry-run diff artifact under the provenance badge', () => {
    renderKind('diff', { content: diffContent, meta: dryRunMeta() });

    expect(screen.getByText(/Dry run\. Simulated output/)).toBeInTheDocument();
    expect(screen.getAllByText(/x\.txt/).length).toBeGreaterThan(0);
  });

  it('frames a dry-run pipeline artifact under the provenance badge', () => {
    renderKind('pipeline', { content: pipelineContent, meta: dryRunMeta() });

    expect(screen.getByText(/Dry run\. Simulated output/)).toBeInTheDocument();
    expect(screen.getByText(/Pipeline #42 · failed/)).toBeInTheDocument();
  });

  it('renders the same kinds unchanged without the flag — no badge, same output', () => {
    const md = renderKind('markdown', { content: '# Changelog\nhello-md', meta: {} });
    expect(md.queryByText(/Dry run/)).not.toBeInTheDocument();
    expect(md.queryByText(/Simulated output/)).not.toBeInTheDocument();
    // the renderers' own output is untouched by the composition
    expect(md.getByText('hello-md')).toBeInTheDocument();
    md.unmount();

    const diff = renderKind('diff', { content: diffContent, meta: {} });
    expect(diff.queryByText(/Dry run/)).not.toBeInTheDocument();
    expect(diff.queryByText(/Simulated output/)).not.toBeInTheDocument();
    expect(diff.getAllByText(/x\.txt/).length).toBeGreaterThan(0);
    diff.unmount();

    const pipeline = renderKind('pipeline', { content: pipelineContent, meta: {} });
    expect(pipeline.queryByText(/Dry run/)).not.toBeInTheDocument();
    expect(pipeline.queryByText(/Simulated output/)).not.toBeInTheDocument();
    expect(pipeline.getByText(/Pipeline #42 · failed/)).toBeInTheDocument();
    pipeline.unmount();
  });

  it('reads the flag tolerantly — anything but the literal true is a real artifact', () => {
    renderKind('markdown', { content: 'real run', meta: { [ARTIFACT_META.DRY_RUN]: 'yes' } });

    expect(screen.queryByText(/Dry run/)).not.toBeInTheDocument();
    expect(screen.getByText('real run')).toBeInTheDocument();
  });

  it('applies the wrapper only at the registry dispatch point — the raw <pre> fallback stays unwrapped', () => {
    const Fallback = fallbackArtifactRenderer;
    const { container } = render(<Fallback artifact={{ content: 'raw body', meta: dryRunMeta() }} />);

    expect(screen.getByText('raw body')).toBeInTheDocument();
    expect(container.querySelector('pre')).toBeInTheDocument();
    expect(screen.queryByText(/Dry run/)).not.toBeInTheDocument();
  });

  it("shows the badge end to end through the generic panel's registry dispatch", () => {
    renderPanel(
      queryClient => {
        queryClient.setQueryData(queryKeys.artifacts.detail(mdArtifact.id), {
          content: '# Changelog\nhello-md',
          meta: dryRunMeta(),
        });
      },
      { artifacts: [mdArtifact] }
    );

    expect(screen.getByText(/Dry run\. Simulated output/)).toBeInTheDocument();
    expect(screen.getByText('hello-md')).toBeInTheDocument();
  });
});

describe('generic declarative panel — in-flow reconfiguration (task 05)', () => {
  it('offers Configure for a pending node', () => {
    renderPanel(() => undefined, { status: 'pending', artifacts: [] });
    expect(screen.getByRole('button', { name: 'Configure' })).toBeInTheDocument();
  });

  it('offers Configure for a failed node', () => {
    renderPanel(() => undefined, { status: 'failed', artifacts: [] });
    expect(screen.getByRole('button', { name: 'Configure' })).toBeInTheDocument();
  });

  it('offers no Configure for a running node (the engine rejects the edit)', () => {
    renderPanel(() => undefined, { status: 'running', artifacts: [] });
    expect(screen.queryByRole('button', { name: 'Configure' })).not.toBeInTheDocument();
  });

  it('offers no Configure for a done node', () => {
    renderPanel(() => undefined, { status: 'done', artifacts: [] });
    expect(screen.queryByRole('button', { name: 'Configure' })).not.toBeInTheDocument();
  });
});

describe('built-in PipelineView — revamped status and actions', () => {
  const gateNode: Node = {
    ...node,
    nodeKey: 'ci',
    type: 'pipeline',
    kind: 'builtin',
    status: FLOW_STATUS.FAILED,
    artifacts: [],
    output: { pipelineId: 7, status: 'failed', fixes: 2 },
  };
  const gateFlow: FlowData = {
    ...flow,
    mrUrl: 'https://git.example.com/o/r/-/merge_requests/1',
    branches: [],
  };

  const renderView = (nodeOverride: Partial<Node>) => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    return render(
      <QueryClientProvider client={queryClient}>
        <NodePanelContext.Provider value={panelContext({ ...gateNode, ...nodeOverride }, gateFlow)}>
          <PipelineView />
        </NodePanelContext.Provider>
      </QueryClientProvider>
    );
  };

  it('renders the failed gate with its recorded pipeline and actions', () => {
    renderView({});
    // the status alert above the tabs carries the recorded pipeline and the empty state
    expect(screen.getByText(/Pipeline #7 · failed/)).toBeInTheDocument();
    expect(screen.getByText('No pipeline fix runs yet.')).toBeInTheDocument();
    // the footer keeps both affordances
    expect(screen.getByRole('button', { name: 'Retry pipeline #7' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Re-run CI gate' })).toBeInTheDocument();
  });

  it('renders the green gate with its result and re-check action', () => {
    renderView({ status: FLOW_STATUS.DONE, output: { pipelineId: 7, status: 'success', fixes: 2 } });
    // the status alert above the tabs owns the green result banner
    expect(screen.getByText('Pipeline #7 is green after 2 fix runs.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Re-run CI gate' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Retry pipeline #7' })).not.toBeInTheDocument();
  });
});
