/**
 * Regression (CTM-10906 flow): the whole-build run's `prompt_body` config
 * knob must resolve as a BODY to render (`promptIsBody: true`), never as a
 * verbatim override. The verbatim fold sent the raw `{{run.implementNote}}` /
 * `{{plan.approved}}` / `{{plan.checklist}}` tokens to the build agent
 * unfilled — the computed vars were built and then discarded by
 * `PromptLibrary.resolve`'s override branch.
 *
 * Runs against the isolated dockerized Postgres test database (AGENTS.md §1).
 */
import { beforeAll, afterEach, describe, expect, it, vi } from 'vitest';

import { assignTestDatabase, resetTestDatabase } from '../../../../../tests/helpers/testDatabase';

assignTestDatabase();

beforeAll(resetTestDatabase);

const { BuildNode } = await import('./buildNode');
const { worktreeManager } = await import('../../../runtime/worktreeLifecycle');
import type { FlowCtx } from '../../shared/runContext/types/flowContext';
import type { FlowContextHelper } from '../../shared/runContext/flowContextHelper';
import type { NodeSupport } from '../../shared/nodeSupport';
import type { NodeRow } from '../../../../db/rows';
import type { AgentRunner } from '../../../harness/harnessExports';

const KNOB_BODY =
  '{{run.implementNote}}\n\n## Approved plan\n{{plan.approved}}\n\n{{plan.checklist}}';
const PLAN = '# The approved plan for CTM-10906';

const nodeRow = (): NodeRow =>
  ({
    id: 'node_body_knob',
    flowId: 'flw_body_knob',
    nodeKey: 'build',
    type: 'build',
    status: 'pending',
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
  }) as unknown as NodeRow;

const TASK_VARS = {
  'task.context': 'T-KNOB context',
  'task.key': 'T-KNOB',
  'task.summary': 'body knob parity',
  'task.type': 'story',
  'task.description': 'body knob task description',
  'task.status': 'open',
  'task.priority': 'P2',
  'task.issue_type': 'story',
  'task.canonical_status': 'todo',
  'task.canonical_priority': 'medium',
  'task.canonical_issue_type': 'story',
  'task.repo_url': 'https://git.example.com/repo.git',
};

const localCtxHelper = {
  taskLabel: () => 'story',
  taskContext: () => 'T-KNOB context',
  taskPromptVars: () => TASK_VARS,
  execMode: () => 'local',
  buildBranch: () => 'feat/knob',
  requireRunCwd: () => '/wt/build',
  makeDiff: async () => ({ raw: 'diff raw', stat: '+1 -1' }),
  baseShaOf: async () => null,
  headShaOf: async () => null,
} as unknown as FlowContextHelper;

interface Journal {
  startInputs: { prompt: string }[];
  nodePatches: Record<string, unknown>[];
}

const stubRunner = (j: Journal): AgentRunner =>
  ({
    startAgent: (_ctx: unknown, input: { prompt: string }) => {
      j.startInputs.push(input);
      return Promise.resolve({ agentId: 'agt_knob', runId: 'run_knob' });
    },
    executeRun: (_ctx: unknown, _nodeId: string, start: () => Promise<unknown>) =>
      start().then(() => ({
        result: { status: 'finished', result: 'pushed the fixes', sessionId: 's1', durationMs: 1, usage: null },
        usage: {},
      })),
  }) as unknown as AgentRunner;

const stubSupport = (j: Journal, node: NodeRow): NodeSupport =>
  ({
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
    publishOutcome: (p: { outcome: { status: string; output: Record<string, unknown> } }) => {
      j.nodePatches.push({ status: p.outcome.status, output: p.outcome.output });
    },
    lastAgentId: () => null,
    emit: () => {},
    emitLifecycle: () => {},
    saveArtifact: () => ({ id: 'art_stub_1' }),
    transaction: async (fn: (tx: unknown) => Promise<unknown>) => fn({}),
    setFlowBranch: () => {},
    latestArtifact: () => null,
    nodeStatus: () => 'running',
    requiresApproval: () => Promise.resolve(false),
  }) as unknown as NodeSupport;

const ctx: FlowCtx = {
  flow: {
    id: 'flw_body_knob',
    taskId: 'task_knob',
    name: 'body knob parity',
    status: 'active',
    executionMode: 'local',
    mrBranch: 'feat/knob',
    worktreeDir: '/wt/build',
  },
  task: {
    id: 'task_knob',
    type: 'generic',
    key: 'T-KNOB',
    summary: 'body knob parity',
    fields: {},
    status: 'open',
    issueType: 'story',
    priority: 'P2',
    canonicalStatus: 'todo',
    canonicalIssueType: 'story',
    canonicalPriority: 'medium',
  },
  repo: { defaultBranch: 'main', localPath: '/tmp/fixture-hub' },
} as unknown as FlowCtx;

describe('build run — the prompt_body knob renders as a body, never verbatim', () => {
  afterEach(() => vi.restoreAllMocks());

  it('a whole build with a prompt_body knob sends the RENDERED body — no raw tokens reach the agent', async () => {
    const j: Journal = { startInputs: [], nodePatches: [] };
    const ensureSpy = vi
      .spyOn(worktreeManager, 'ensureFlowWorktree')
      .mockResolvedValue({ dir: '/wt/build', setupNote: null });
    const def = new BuildNode(stubSupport(j, nodeRow()), stubRunner(j), localCtxHelper);

    await def.run(ctx, { plan: PLAN, prompt: null, promptIsBody: false, branchName: null, feedback: null, model: null }, {
      prompt_body: KNOB_BODY,
    });

    expect(ensureSpy).toHaveBeenCalled();
    const prompt = j.startInputs[0]?.prompt;
    if (prompt == null) throw new Error('the build never started an agent');

    // every token in the knob body resolved — none rode verbatim
    expect(prompt).not.toContain('{{run.implementNote}}');
    expect(prompt).not.toContain('{{plan.approved}}');
    expect(prompt).not.toContain('{{plan.checklist}}');

    // the vars landed: the implement note and the approved plan (fenced)
    expect(prompt).toContain('already checked out on branch');
    expect(prompt).toContain(PLAN);
  });

  it('the whole-build fold records the body input with promptIsBody: true (retry parity)', async () => {
    const j: Journal = { startInputs: [], nodePatches: [] };
    vi.spyOn(worktreeManager, 'ensureFlowWorktree').mockResolvedValue({ dir: '/wt/build', setupNote: null });
    const def = new BuildNode(stubSupport(j, nodeRow()), stubRunner(j), localCtxHelper);

    await def.run(ctx, { plan: PLAN, prompt: null, promptIsBody: false, branchName: null, feedback: null, model: null }, {
      prompt_body: KNOB_BODY,
    });

    const recorded = j.nodePatches.find(p => typeof p.input === 'string');
    if (recorded == null || typeof recorded.input !== 'string') throw new Error('the build recorded no input blob');
    const blob = JSON.parse(recorded.input) as Record<string, unknown>;
    expect(blob.promptIsBody).toBe(true);
  });
});
