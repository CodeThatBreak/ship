/**
 * BuildNode — chat/refine/recover/commit-fix integrity (T14): the
 * no-agent fallback carries branch/prompt fields, refine never clobbers
 * a good branch with '' nor records the agent reply as a placeholder
 * diff, recovery publishes the recovered branch, and the diff artifact
 * save is duplicate-safe across a crash/recovery re-entry.
 *
 * Fakes follow `chatFirstTurn.test.ts` (stub support/runner/ctxHelper;
 * the branch-fact and plan-step reads hit the isolated test database).
 */
import { beforeAll, describe, expect, it } from 'vitest';

import { assignTestDatabase, resetTestDatabase } from '../../../../../tests/helpers/testDatabase';

assignTestDatabase();
beforeAll(resetTestDatabase);

const { BuildNode } = await import('./buildNode');
const { BuildRunSupport } = await import('./buildRunSupport');
const { branchStore } = await import('./branchStore');
const { db } = await import('../../../../db/app');
import type { FlowCtx } from '../../shared/runContext/types/flowContext';
import type { FlowContextHelper } from '../../shared/runContext/flowContextHelper';
import type { NodeSupport } from '../../shared/nodeSupport';
import type { NodeRow } from '../../../../db/rows';
import type { AgentRunner } from '../../../harness/harnessExports';
import type { AgentRunResult } from '../../../ports/agentPort';

interface SavedArtifact {
  nodeId: string;
  flowId: string;
  kind: string;
  content: string;
  meta: unknown;
}

interface Journal {
  startAgentInputs: Record<string, unknown>[];
  labels: string[];
  nodePatches: Record<string, unknown>[];
  published: { status: string; output: Record<string, unknown> }[];
  savedArtifacts: SavedArtifact[];
  emitted: { kind: string; message: string }[];
}

const newJournal = (): Journal => ({
  startAgentInputs: [],
  labels: [],
  nodePatches: [],
  published: [],
  savedArtifacts: [],
  emitted: [],
});

const recordedInputs = (j: Journal): Record<string, unknown>[] =>
  j.nodePatches
    .filter(p => typeof p.input === 'string')
    .map(p => JSON.parse(p.input as string) as Record<string, unknown>);

const nodeRow = (over: Partial<NodeRow> = {}): NodeRow =>
  ({
    id: 'node_bld',
    flowId: 'flw_bld',
    nodeKey: 'build',
    type: 'build',
    status: 'running',
    attemptId: null,
    agentId: null,
    agentRef: null,
    sessionId: null,
    label: null,
    config: null,
    joinMode: null,
    input: null,
    output: null,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    ...over,
  }) as unknown as NodeRow;

const ctxFor = (flowId: string, mrBranch: string | null): FlowCtx =>
  ({
    flow: {
      id: flowId,
      taskId: `task_${flowId}`,
      name: 'build node test',
      status: 'active',
      executionMode: 'cloud',
      mrIid: null,
      mrBranch,
      repoUrl: 'https://gitlab.example/g/p',
    },
    task: {
      id: `task_${flowId}`,
      type: 'generic',
      key: 'T-BLD',
      summary: 'build node integrity',
      fields: {},
      status: 'open',
      issueType: 'story',
      priority: 'P2',
    },
    repo: { defaultBranch: 'main', default_branch: 'main' },
  }) as unknown as FlowCtx;

const ctxHelperFor = (opts: {
  buildBranch?: string;
  diff?: { raw: string; stat: string } | null;
}): FlowContextHelper =>
  ({
    taskLabel: () => 'story',
    taskContext: () => 'T-BLD context',
    taskPromptVars: () => ({ 'task.context': 'T-BLD context', 'task.type': 'story', 'task.key': 'T-BLD' }),
    execMode: () => 'cloud',
    buildBranch: () => opts.buildBranch ?? 'bugfix/computed-1',
    localPath: () => undefined,
    requireRunCwd: () => undefined,
    makeDiff: async () => opts.diff ?? null,
    baseShaOf: async () => null,
    headShaOf: async () => null,
  }) as unknown as FlowContextHelper;

const stubRunner = (j: Journal, response: string): AgentRunner =>
  ({
    startAgent: (_c: unknown, input: Record<string, unknown>) => {
      j.startAgentInputs.push(input);
      return Promise.resolve({ agentId: 'agent_1', runId: 'run_1' });
    },
    executeRun: (_c: unknown, _n: string, start: () => Promise<unknown>, label: string) => {
      j.labels.push(label);
      return start().then(() => ({
        result: { status: 'finished', result: response, sessionId: 's1', durationMs: 1, usage: null },
      }));
    },
  }) as unknown as AgentRunner;

const stubSupport = (j: Journal, node: NodeRow): NodeSupport => {
  let artifactSeq = 0;
  const support = {
    nodeByKey: () => node,
    setNode: (_id: string, patch: Record<string, unknown>) => {
      j.nodePatches.push(patch);
    },
    heartbeatLeases: () => {},
    applyTransition: (
      _f: string,
      _k: string,
      _key: string,
      o?: { toStatus?: string; patch?: Record<string, unknown> }
    ) => {
      j.nodePatches.push({ status: o?.toStatus, ...(o?.patch ?? {}) });
      return true;
    },
    applyTransitionFenced: (params: { key: string; toStatus?: string; attemptId?: string }) => {
      j.nodePatches.push({ status: params.toStatus, key: params.key, attemptId: params.attemptId, fenced: true });
    },
    publishOutcome: (p: { outcome: { status: string; output: Record<string, unknown> } }) => {
      j.published.push({ status: p.outcome.status, output: p.outcome.output });
    },
    lastAgentId: () => 'agent_1',
    emit: (_flowId: string, _nodeId: string, kind: string, message: string) => {
      j.emitted.push({ kind, message });
    },
    emitLifecycle: () => {},
    saveArtifact: (nodeId: string, flowId: string, kind: string, content: string, meta?: unknown) => {
      artifactSeq += 1;
      j.savedArtifacts.push({ nodeId, flowId, kind, content, meta });
      return { id: `art_stub_${artifactSeq}` };
    },
    transaction: async (fn: (tx: unknown) => Promise<unknown>) => fn({}),
    setFlowBranch: () => {},
    latestArtifact: (flowId: string, kind: string, opts?: { nodeType?: string }) => {
      if (kind === 'plan' && opts?.nodeType === 'plan') {
        return Promise.resolve({ id: 'art_plan_bld', version: 1, content: '# Approved plan\n\nsteps.', meta: null });
      }
      if (kind === 'diff') {
        const last = [...j.savedArtifacts].reverse().find(a => a.kind === 'diff');
        return Promise.resolve(last ? { id: 'art_existing', version: 1, content: last.content, meta: last.meta } : null);
      }
      return Promise.resolve(null);
    },
    nodeStatus: () => 'running',
    nodeAttemptId: () => node.attemptId ?? null,
    branchesOf: () => [],
    branchMrIid: () => null,
    agentReplies: () => [],
    recordAgentReply: () => {},
    resolveComments: () => {},
    requiresApproval: () => Promise.resolve(false),
  };
  return support as unknown as NodeSupport;
};

const diffSaves = (j: Journal): SavedArtifact[] => j.savedArtifacts.filter(a => a.kind === 'diff');

describe('BuildNode refine — no-agent fallback (T14 item 1)', () => {
  it('carries branchName/prompt/promptIsBody/model into the fallback whole build', async () => {
    const flowId = 'flw_bld_fb';
    await db.prisma.task.create({
      data: {
        id: `task_${flowId}`,
        type: 'generic',
        key: 'T-BLD-FB',
        summary: 'fallback test',
        status: 'open',
        issueType: 'story',
        priority: 'P2',
      },
    });
    await db.prisma.flow.create({
      data: {
        id: flowId,
        taskId: `task_${flowId}`,
        name: 'fallback flow',
        status: 'active',
        executionMode: 'cloud',
        repoUrl: 'https://gitlab.example/g/p',
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    });
    await branchStore.upsert(flowId, 'feat/named', { gitBranch: 'feat/named-git', status: 'done' });

    const j = newJournal();
    const fence = 'built\n```json build-progress\n{"completed":[]}\n```';
    const def = new BuildNode(
      stubSupport(j, nodeRow({ flowId, agentId: null })),
      stubRunner(j, fence),
      ctxHelperFor({})
    );
    await def.run(
      ctxFor(flowId, null),
      {
        plan: null,
        feedback: 'fix the rejected push',
        branchName: 'feat/named',
        prompt: 'Custom body prompt',
        promptIsBody: true,
        model: 'model-fb',
      },
      {}
    );
    expect(j.labels).toEqual(['build']);
    const recorded = recordedInputs(j)[0];
    if (!recorded) throw new Error('the fallback build recorded no input blob');
    expect(recorded.branchName).toBe('feat/named');
    expect(recorded.promptIsBody).toBe(true);
    expect(recorded.model).toBe('model-fb');
    expect(recorded.plan).toContain('Developer note: fix the rejected push');
    // the named branch's git ref is the outcome branch — not a recomputed one
    expect(j.published.at(-1)?.output.branch).toBe('feat/named-git');
  });
});

describe('BuildNode refine — branch integrity (T14 item 2)', () => {
  it('keeps the previous output branch when the refine resolves none, and never saves the reply as the diff', async () => {
    const j = newJournal();
    const node = nodeRow({
      agentId: 'agent_prev',
      output: { branch: 'feat/previous-good', latestArtifact: 'art_prev' },
    });
    const def = new BuildNode(stubSupport(j, node), stubRunner(j, 'refined reply text'), ctxHelperFor({ diff: null }));
    await def.run(
      ctxFor('flw_bld', null),
      { plan: null, feedback: 'tighten it', branchName: null, prompt: null, promptIsBody: false, model: null },
      {}
    );
    const published = j.published.at(-1);
    if (!published) throw new Error('the refine published no outcome');
    expect(published.status).toBe('done');
    expect(published.output.branch).toBe('feat/previous-good');
    const saves = diffSaves(j);
    expect(saves).toHaveLength(1);
    expect(saves[0]?.content).toBe('(diff unavailable. Fetch from GitLab)');
    expect(saves[0]?.content).not.toContain('refined reply text');
    expect(saves[0]?.meta).toMatchObject({ branch: 'feat/previous-good' });
  });

  it('fails typed (no artifact, no branch clobber) when no branch resolves at all', async () => {
    const j = newJournal();
    const node = nodeRow({ agentId: 'agent_prev', output: {} });
    const def = new BuildNode(
      stubSupport(j, node),
      stubRunner(j, 'refined reply text'),
      ctxHelperFor({ buildBranch: '', diff: null })
    );
    const outcome = await def.run(
      ctxFor('flw_bld', null),
      { plan: null, feedback: 'tighten it', branchName: null, prompt: null, promptIsBody: false, model: null },
      {}
    );
    expect(outcome.status).toBe('failed');
    expect(outcome.output).toEqual({});
    expect(diffSaves(j)).toEqual([]);
    expect(j.emitted.some(e => e.kind === 'output_contract_violation')).toBe(true);
  });
});

describe('BuildNode recover (T14 items 2/6)', () => {
  it('recovers onto the agent-reported branch and saves the diff once', async () => {
    const j = newJournal();
    const def = new BuildNode(stubSupport(j, nodeRow()), stubRunner(j, ''), ctxHelperFor({ diff: null }));
    const result = {
      status: 'finished',
      result: 'built it',
      git: { branches: [{ branch: 'feat/recovered' }] },
    } as unknown as AgentRunResult;
    const recovered = await def.recover(ctxFor('flw_bld', null), nodeRow(), result, 'restarted mid-run');
    expect(recovered.kind).toBe('recovered');
    expect(j.published.at(-1)?.output.branch).toBe('feat/recovered');
    const saves = diffSaves(j);
    expect(saves).toHaveLength(1);
    expect(saves[0]?.meta).toMatchObject({ branch: 'feat/recovered', recovered: true });
  });

  it('a second recoverBranch re-entry reuses the crashed run\u2019s diff artifact (duplicate-safe)', async () => {
    const j = newJournal();
    const node = nodeRow();
    const def = new BuildNode(stubSupport(j, node), stubRunner(j, ''), ctxHelperFor({ diff: null }));
    const ctx = ctxFor('flw_bld', null);
    await def.recoverBranch(ctx, node, 'feat/recovered', 'note');
    await def.recoverBranch(ctx, node, 'feat/recovered', 'note');
    expect(diffSaves(j)).toHaveLength(1);
  });
});

describe('BuildRunSupport.diffArtifact — duplicate guard (T14 item 6)', () => {
  it('reuses an existing same-branch/same-content diff artifact instead of saving again', async () => {
    const j = newJournal();
    const support = stubSupport(j, nodeRow());
    const run = new BuildRunSupport(support, ctxHelperFor({ diff: { raw: 'diff raw', stat: '+1 -1' } }));
    const first = await run.diffArtifact(ctxFor('flw_bld', null), 'node_bld', 'feat/x');
    const second = await run.diffArtifact(ctxFor('flw_bld', null), 'node_bld', 'feat/x');
    // the stub's latest-diff read synthesizes the saved row's id
    expect(second.id).toBe('art_existing');
    expect(first.id).toBe('art_stub_1');
    expect(diffSaves(j)).toHaveLength(1);
  });
});
