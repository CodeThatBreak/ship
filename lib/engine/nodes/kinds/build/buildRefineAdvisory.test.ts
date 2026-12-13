/**
 * Prompt-mechanism §3.4 (single assembly — no post-assembly mutation): the
 * deps-setup advisory has ONE author (`shared/constants/setupAdvisory`). A
 * local build refine with a worktree setup note must carry the sentence
 * EXACTLY ONCE — the build prompt owner appends it, and the harness's
 * worktree-ensure path (which used to append a duplicate copy) no longer
 * does. The append rides `appendRunBlock`, so the note can't leave double
 * blank runs in the prompt.
 *
 * Runs against the isolated dockerized Postgres test database (AGENTS.md §1).
 */
import { beforeAll, afterEach, describe, expect, it, vi } from 'vitest';

import { assignTestDatabase, resetTestDatabase } from '../../../../../tests/helpers/testDatabase';

assignTestDatabase();

beforeAll(resetTestDatabase);

const { BuildNode } = await import('./buildNode');
const { worktreeManager } = await import('../../../runtime/worktreeLifecycle');
const { prompts } = await import('../../../prompts/promptLibrary');
const { TASK_PROMPT_VAR_NAMES } = await import('../../../prompts/vars/promptVars');
import type { FlowCtx } from '../../shared/runContext/types/flowContext';
import type { FlowContextHelper } from '../../shared/runContext/flowContextHelper';
import type { NodeSupport } from '../../shared/nodeSupport';
import type { NodeRow } from '../../../../db/rows';
import type { AgentRunner } from '../../../harness/harnessExports';

const SETUP_NOTE = 'node_modules is missing in this worktree';

const nodeRow = (): NodeRow =>
  ({
    id: 'node_refine_adv',
    flowId: 'flw_refine_adv',
    nodeKey: 'build',
    type: 'build',
    status: 'awaiting_approval',
    attemptId: null,
    agentId: 'agent_prev',
    agentRef: null,
    sessionId: null,
    label: null,
    config: null,
    joinMode: null,
    input: null,
    output: { branch: 'feat/adv', latestArtifact: 'art_diff' },
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  }) as unknown as NodeRow;

/** Local-mode context helper: the only mode where a worktree ensure produces
 *  a setup note (the advisory's whole reason to exist). */
const TASK_VARS = {
  'task.context': 'T-ADV context',
  'task.key': 'T-ADV',
  'task.summary': 'advisory parity',
  'task.type': 'story',
  'task.description': 'build refine task description',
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
  taskContext: () => 'T-ADV context',
  taskPromptVars: () => TASK_VARS,
  execMode: () => 'local',
  buildBranch: () => 'feat/adv',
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
      return Promise.resolve({ agentId: 'agt_adv', runId: 'run_adv' });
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
    lastAgentId: () => 'agent_prev',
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
    id: 'flw_refine_adv',
    taskId: 'task_adv',
    name: 'advisory parity',
    status: 'active',
    executionMode: 'local',
    mrBranch: 'feat/adv',
    worktreeDir: '/wt/build',
  },
  task: {
    id: 'task_adv',
    type: 'generic',
    key: 'T-ADV',
    summary: 'advisory parity',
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

describe('build refine — one setup advisory, normalized (prompt-mechanism §3.4)', () => {
  afterEach(() => vi.restoreAllMocks());

  it('a local refine with a worktree setup note carries the advisory EXACTLY ONCE', async () => {
    const j: Journal = { startInputs: [], nodePatches: [] };
    const ensureSpy = vi
      .spyOn(worktreeManager, 'ensureFlowWorktree')
      .mockResolvedValue({ dir: '/wt/build', setupNote: SETUP_NOTE });
    const def = new BuildNode(stubSupport(j, nodeRow()), stubRunner(j), localCtxHelper);

    await def.run(
      ctx,
      { feedback: 'Squash the commits', model: null, plan: null, prompt: null, promptIsBody: false, branchName: null },
      {}
    );

    expect(ensureSpy).toHaveBeenCalled();
    const prompt = j.startInputs[0]?.prompt;
    if (prompt == null) throw new Error('the refine never started an agent');

    const advisory = `${SETUP_NOTE} If the changes need dependencies, run the repo's dependency setup yourself before building/testing.`;
    // exactly one author: the refine append through the shared constant — the
    // harness's worktree-ensure path no longer adds a second copy
    expect(prompt.split(advisory).length - 1).toBe(1);
    // the developer's feedback still rides dev.message in the refine body
    expect(prompt).toContain('Squash the commits');
  });

  it('the refine call site provides every task var', async () => {
    const j: Journal = { startInputs: [], nodePatches: [] };
    vi.spyOn(worktreeManager, 'ensureFlowWorktree').mockResolvedValue({ dir: '/wt/build', setupNote: null });
    const resolveSpy = vi.spyOn(prompts, 'resolve');
    const def = new BuildNode(stubSupport(j, nodeRow()), stubRunner(j), localCtxHelper);

    await def.run(
      ctx,
      { feedback: 'Squash the commits', model: null, plan: null, prompt: null, promptIsBody: false, branchName: null },
      {}
    );

    const vars = resolveSpy.mock.calls[0]?.[1];
    for (const name of TASK_PROMPT_VAR_NAMES) {
      expect(vars?.[name], name).toBeTypeOf('string');
      expect(vars?.[name], name).not.toBe('');
    }
  });

  it('the advisory append is normalized — no double blank runs around the note', async () => {
    const j: Journal = { startInputs: [], nodePatches: [] };
    vi.spyOn(worktreeManager, 'ensureFlowWorktree').mockResolvedValue({ dir: '/wt/build', setupNote: SETUP_NOTE });
    const def = new BuildNode(stubSupport(j, nodeRow()), stubRunner(j), localCtxHelper);

    await def.run(
      ctx,
      { feedback: 'Squash the commits', model: null, plan: null, prompt: null, promptIsBody: false, branchName: null },
      {}
    );

    const prompt = j.startInputs[0]?.prompt;
    if (prompt == null) throw new Error('the refine never started an agent');
    // the raw advisory starts with "\n" (the old concat left a triple newline
    // when joined); the shared append seam collapses it to one blank line
    expect(prompt).toContain(`\n\n${SETUP_NOTE} If the changes need dependencies`);
    expect(prompt).not.toContain('\n\n\n');
  });

  it('no setup note → no advisory and an unchanged prompt', async () => {
    const j: Journal = { startInputs: [], nodePatches: [] };
    vi.spyOn(worktreeManager, 'ensureFlowWorktree').mockResolvedValue({ dir: '/wt/build', setupNote: null });
    const def = new BuildNode(stubSupport(j, nodeRow()), stubRunner(j), localCtxHelper);

    await def.run(
      ctx,
      { feedback: 'Squash the commits', model: null, plan: null, prompt: null, promptIsBody: false, branchName: null },
      {}
    );

    const prompt = j.startInputs[0]?.prompt;
    if (prompt == null) throw new Error('the refine never started an agent');
    expect(prompt).not.toContain('dependency setup');
    expect(prompt).toContain('Squash the commits');
  });
});

describe('build refine — the recorded blob (the advisory is a prompt-side append)', () => {
  it('the recorded input keeps the pre-append refine prompt', async () => {
    const j: Journal = { startInputs: [], nodePatches: [] };
    vi.spyOn(worktreeManager, 'ensureFlowWorktree').mockResolvedValue({ dir: '/wt/build', setupNote: SETUP_NOTE });
    const def = new BuildNode(stubSupport(j, nodeRow()), stubRunner(j), localCtxHelper);

    await def.run(
      ctx,
      { feedback: 'Squash the commits', model: null, plan: null, prompt: null, promptIsBody: false, branchName: null },
      {}
    );

    const recorded = j.nodePatches.find(p => typeof p.input === 'string');
    if (recorded == null || typeof recorded.input !== 'string') throw new Error('the refine recorded no input blob');
    const blob = JSON.parse(recorded.input) as Record<string, unknown>;
    // the refine blob records the feedback (not a prompt override) — a retry
    // re-renders the refine template and re-rides the same append seam, so
    // the advisory is not baked into the record
    expect(blob.prompt).toBeNull();
    expect(blob.feedback).toBe('Squash the commits');
    // cross-check with what the agent received
    expect(j.startInputs[0]?.prompt).toContain('dependency setup');
  });
});
