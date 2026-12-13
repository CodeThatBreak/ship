/**
 * T17 ReviewNode posting integrity: dedupe-before-cap on resume, a poisoned
 * (permanently refused) inline comment recorded failed and skipped around,
 * reconcile against existing MR thread notes, and transient failures still
 * failing the node unrecorded. Runs against the isolated dockerized test
 * database (AGENTS.md §1) — dynamic imports after `assignTestDatabase()`,
 * mirroring chatFirstTurn.test.ts.
 */
import { beforeAll, describe, expect, it } from 'vitest';

import { assignTestDatabase, resetTestDatabase } from '@/tests/helpers/testDatabase';

assignTestDatabase();

beforeAll(resetTestDatabase);

const { ReviewNode } = await import('./reviewNode');
const { reviewCommentPostHash } = await import('./reviewComments');
const { REVIEW_LEDGER_ARTIFACT_KIND } = await import('./constants/ledger');
const { ValidationError } = await import('../../../../errors');
const { GitHostApiError } = await import('../../../ports/gitHostErrors');
type FlowCtx = import('../../shared/runContext/types/flowContext').FlowCtx;
type FlowContextHelper = import('../../shared/runContext/flowContextHelper').FlowContextHelper;
type NodeSupport = import('../../shared/nodeSupport').NodeSupport;
type NodeRow = import('../../../../db/rows').NodeRow;
type AgentRunner = import('../../../harness/harnessExports').AgentRunner;
type GitHostResolver = import('../../../ports/gitHost').GitHostResolver;
type ReviewCommentItem = import('./schema').ReviewCommentItem;

const MR_IID = 7;

const ctx: FlowCtx = {
  flow: {
    id: 'flw_t17',
    taskId: 'task_t17',
    name: 't17 review',
    status: 'active',
    executionMode: 'cloud',
    mrIid: MR_IID,
    mrBranch: 'feature/x',
    repoUrl: 'https://gitlab.example/g/p',
  },
  task: {
    id: 'task_t17',
    type: 'generic',
    key: 'T-T17',
    summary: 't17 review integrity',
    fields: {},
    status: 'open',
    issueType: 'story',
    priority: 'P2',
  },
  repo: { default_branch: 'main' },
} as unknown as FlowCtx;

const ctxHelper = {
  taskLabel: () => 'story',
  taskContext: () => 'T-T17 context',
  taskPromptVars: () => ({ 'task.context': 'T-T17 context', 'task.type': 'story' }),
  execMode: () => 'cloud',
  localPath: () => undefined,
  requireRunCwd: () => undefined,
  makeDiff: async () => ({ raw: 'diff raw', stat: '+1 -1' }),
  baseShaOf: async () => null,
  headShaOf: async () => null,
} as unknown as FlowContextHelper;

type StoredArtifact = { kind: string; content: string; meta: unknown; version: number };
type PublishedOutcome = { status: string; output: Record<string, unknown>; event?: string };
type EmittedEvent = { type: string; message: string };

const nodeRow = (): NodeRow =>
  ({
    id: 'node_t17',
    flow_id: ctx.flow.id,
    node_key: 'review',
    type: 'review',
    status: 'running',
    attemptId: 'att_t17',
    attempt_id: 'att_t17',
    agentId: 'agent_prev',
    agent_id: 'agent_prev',
    agent_ref: null,
    session_id: null,
    label: null,
    config: null,
    input: null,
    output: null,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  }) as unknown as NodeRow;

interface Harness {
  def: InstanceType<typeof ReviewNode>;
  artifacts: StoredArtifact[];
  published: PublishedOutcome[];
  events: EmittedEvent[];
  inlineCalls: { path: string; line: number; body: string }[];
  noteCalls: string[];
  seedDelta: (meta: Record<string, unknown>) => void;
  ledgerMetas: () => Record<string, unknown>[];
}

const makeHarness = (opts: {
  responses: string[];
  failInlineFor?: (path: string) => Error | undefined;
  existingNotes?: { body: string; path: string; line: number }[];
}): Harness => {
  const artifacts: StoredArtifact[] = [];
  const published: PublishedOutcome[] = [];
  const events: EmittedEvent[] = [];
  const inlineCalls: Harness['inlineCalls'] = [];
  const noteCalls: string[] = [];
  const versions = new Map<string, number>();
  const node = nodeRow();

  const support = {
    nodeByKey: () => node,
    setNode: () => undefined,
    heartbeatLeases: () => undefined,
    applyTransition: () => true,
    applyTransitionFenced: () => undefined,
    publishOutcome: (p: { outcome: PublishedOutcome }) => {
      published.push(p.outcome);
    },
    lastAgentId: () => 'agent_1',
    emit: (_flowId: string, _nodeId: string | null, type: string, message: string) => {
      events.push({ type, message });
    },
    emitLifecycle: (_flowId: string, _nodeId: string | null, message: string) => {
      events.push({ type: 'lifecycle', message });
    },
    saveArtifact: (
      _nodeId: string,
      _flowId: string,
      kind: string,
      content: string,
      meta?: unknown
    ): { id: string; version: number } => {
      const version = (versions.get(kind) ?? 0) + 1;
      versions.set(kind, version);
      artifacts.push({ kind, content, meta: meta ?? null, version });
      return { id: `art_${kind}_${version}`, version };
    },
    transaction: async (fn: (tx: unknown) => Promise<unknown>) => fn({}),
    setFlowBranch: () => undefined,
    latestArtifact: (_flowId: string, kind: string) => {
      const found = [...artifacts].reverse().find(a => a.kind === kind);
      return found ? Promise.resolve(found) : Promise.resolve(null);
    },
    artifactsOfKind: (_flowId: string, kind: string) =>
      Promise.resolve([...artifacts].reverse().filter(a => a.kind === kind)),
    nodeStatus: () => 'running',
    nodeAttemptId: () => node.attemptId ?? null,
    branchMrIid: () => null,
    openComments: () => [],
    agentReplies: () => [],
    resolveComments: () => undefined,
    recordAgentReply: () => undefined,
    requiresApproval: () => Promise.resolve(false),
  } as unknown as NodeSupport;

  const runner = {
    startAgent: () => Promise.resolve({ agentId: 'agent_1', runId: 'run_1' }),
    executeRun: (_c: FlowCtx, _n: string, start: () => Promise<unknown>) =>
      start().then(() => ({
        result: {
          status: 'finished',
          result: opts.responses.shift(),
          sessionId: 'session_1',
          durationMs: 1,
          usage: null,
        },
      })),
  } as unknown as AgentRunner;

  const host = {
    getChanges: async () => ({
      changes: [
        { oldPath: 'a.ts', newPath: 'a.ts', diff: '@@ -1 +1 @@' },
        { oldPath: 'b.ts', newPath: 'b.ts', diff: '@@ -1 +1 @@' },
        { oldPath: 'c.ts', newPath: 'c.ts', diff: '@@ -1 +1 @@' },
        { oldPath: 'bad.ts', newPath: 'bad.ts', diff: '@@ -1 +1 @@' },
      ],
      truncated: false,
    }),
    getChangeRequest: async () => ({
      state: 'opened',
      targetBranch: 'main',
      diffRefs: { baseSha: 'b', startSha: 's', headSha: 'h' },
    }),
    createComment: async (_repoUrl: string, _mrIid: number, body: string) => {
      noteCalls.push(body);
      return {};
    },
    createInlineComment: async (
      _repoUrl: string,
      _mrIid: number,
      input: { path: string; line: number; body: string }
    ) => {
      inlineCalls.push(input);
      const failure = opts.failInlineFor?.(input.path);
      if (failure) throw failure;
      return {};
    },
    listComments: async () =>
      (opts.existingNotes ?? []).map((n, i) => ({
        id: `gl_note_${i}`,
        threadId: `gl_disc_${i}`,
        body: n.body,
        author: 'devflow-bot',
        resolvable: false,
        resolved: false,
        system: false,
        path: n.path,
        line: n.line,
        createdAt: '2026-01-01T00:00:00Z',
      })),
  };
  const gitHosts = { forRepo: async () => host } as unknown as GitHostResolver;

  return {
    def: new ReviewNode(support, runner, ctxHelper, gitHosts),
    artifacts,
    published,
    events,
    inlineCalls,
    noteCalls,
    seedDelta: (meta: Record<string, unknown>) => {
      artifacts.push({ kind: REVIEW_LEDGER_ARTIFACT_KIND, content: '{}', meta, version: artifacts.length + 1 });
    },
    ledgerMetas: () =>
      artifacts
        .filter(a => a.kind === REVIEW_LEDGER_ARTIFACT_KIND)
        .map(a => a.meta as Record<string, unknown>),
  };
};

const runReview = async (h: Harness, config: Record<string, unknown>) => {
  const input = { instructions: null, prompt: null, promptIsBody: false, branchName: null, model: null };
  await h.def.run(ctx, input as never, config);
};

const c = (file: string, line: number, body: string): ReviewCommentItem => ({ file, line, body });

describe('ReviewNode posting integrity (T17)', () => {
  it('resume: dedupe before cap — already-posted comments do not consume max_comments', async () => {
    const comments = [c('a.ts', 1, 'one'), c('b.ts', 2, 'two'), c('c.ts', 3, 'three')];
    const h = makeHarness({ responses: [JSON.stringify(comments)] });
    h.seedDelta({ hash: reviewCommentPostHash(MR_IID, comments[0] as ReviewCommentItem, 'inline'), state: 'posted' });

    await runReview(h, { max_comments: 2, comment_style: 'inline' });

    expect(h.inlineCalls.map(call => call.path)).toEqual(['b.ts', 'c.ts']);
    expect(h.published.at(-1)).toMatchObject({ status: 'done', output: { comments: 2 } });
    // one O(1) delta per recorded comment; no growing-array rewrites
    expect(h.ledgerMetas().filter(m => m.state === 'posted')).toHaveLength(3);
    expect(h.artifacts.filter(a => a.kind === 'review').every(a => !('postedHashes' in (a.meta as object)))).toBe(true);
  });

  it('poisoned comment: recorded failed, skipped loudly, later comments post; retry does not re-hit it', async () => {
    const comments = [c('bad.ts', 1, 'poison'), c('a.ts', 1, 'one'), c('b.ts', 2, 'two')];
    const failBad = (path: string) =>
      path === 'bad.ts' ? new ValidationError('cannot anchor inline comment on bad.ts:1. Path missing from MR diff') : undefined;
    const h1 = makeHarness({ responses: [JSON.stringify(comments)], failInlineFor: failBad });

    await runReview(h1, { comment_style: 'inline' });

    // every comment attempted despite the first failing; good ones posted
    expect(h1.inlineCalls.map(call => call.path)).toEqual(['bad.ts', 'a.ts', 'b.ts']);
    expect(h1.published.at(-1)).toMatchObject({ status: 'done', output: { comments: 2 } });
    expect(h1.events.some(e => e.message.includes('1 skipped (unpostable'))).toBe(true);
    const failed = h1.ledgerMetas().filter(m => m.state === 'failed');
    expect(failed).toHaveLength(1);
    expect(failed[0]).toMatchObject({
      hash: reviewCommentPostHash(MR_IID, comments[0] as ReviewCommentItem, 'inline'),
    });
    expect(String(failed[0]?.reason)).toContain('cannot anchor');
    expect(h1.events.some(e => e.type === 'error' && e.message.includes('bad.ts:1'))).toBe(true);

    // retry with the same output: the poisoned comment is skipped from the
    // ledger (never re-posted), and posted comments are not re-posted
    const h2 = makeHarness({ responses: [JSON.stringify(comments)], failInlineFor: failBad });
    for (const meta of h1.ledgerMetas()) h2.seedDelta(meta);
    await runReview(h2, { comment_style: 'inline' });
    expect(h2.inlineCalls).toEqual([]);
    expect(h2.published.at(-1)).toMatchObject({ status: 'done', output: { comments: 0 } });
    expect(h2.events.some(e => e.message.includes('1 skipped (unpostable'))).toBe(true);
  });

  it('reconcile: a comment the crash-window already posted is not double-posted', async () => {
    const comments = [c('a.ts', 1, 'one'), c('b.ts', 2, 'two')];
    const h = makeHarness({
      responses: [JSON.stringify(comments)],
      existingNotes: [{ body: `**AI Review**\n\n${(comments[0] as ReviewCommentItem).body}`, path: 'a.ts', line: 1 }],
    });

    await runReview(h, { comment_style: 'inline' });

    expect(h.inlineCalls.map(call => call.path)).toEqual(['b.ts']);
    const reconciled = h.ledgerMetas().find(m => m.reconciled === true);
    expect(reconciled).toMatchObject({
      hash: reviewCommentPostHash(MR_IID, comments[0] as ReviewCommentItem, 'inline'),
      state: 'posted',
    });
    expect(h.events.some(e => e.message.includes('1 already on the MR (reconciled)'))).toBe(true);
  });

  it('transient failure: node fails, nothing recorded for the hash, later comments not attempted', async () => {
    const comments = [c('a.ts', 1, 'one'), c('b.ts', 2, 'two')];
    const h = makeHarness({
      responses: [JSON.stringify(comments)],
      failInlineFor: path => (path === 'a.ts' ? new GitHostApiError('Git host x failed (503): down', 'x', 503) : undefined),
    });

    await runReview(h, { comment_style: 'inline' });

    expect(h.inlineCalls.map(call => call.path)).toEqual(['a.ts']);
    expect(h.published.at(-1)).toMatchObject({ status: 'failed', output: { comments: 0 } });
    expect(h.ledgerMetas()).toEqual([]);
  });
});
