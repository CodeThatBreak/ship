import { describe, expect, it, vi } from 'vitest';
import type { NodeRow } from '../../../../db/rows';
import type { AgentRunner } from '../../../harness/harnessExports';
import type { GitHostResolver } from '../../../ports/gitHost';
import type { FlowContextHelper } from '../../shared/runContext/flowContextHelper';
import type { FlowCtx } from '../../shared/runContext/types/flowContext';
import type { NodeSupport } from '../../shared/nodeSupport';
import { PipelineInput } from './schema';

await import('../../registry');
const { GateFixRunner } = await import('./gateFixRunner');
const { prompts } = await import('../../../prompts/promptLibrary');
const { TASK_PROMPT_VAR_NAMES } = await import('../../../prompts/vars/promptVars');

const ctx = {
  flow: { id: 'flow_1', repoUrl: 'https://git.example.com/repo.git', executionMode: 'cloud' },
  task: { key: 'T-1' },
} as unknown as FlowCtx;

const node = { id: 'node_1', nodeKey: 'pipeline' } as unknown as NodeRow;

/** The full task vocabulary the shared builder provides at this call site. */
const TASK_VARS = {
  'task.context': 'T-1 context',
  'task.type': 'story',
  'task.key': 'T-1',
  'task.summary': 'pipeline fix test',
  'task.description': 'pipeline task description',
  'task.status': 'open',
  'task.priority': 'P2',
  'task.issue_type': 'story',
  'task.canonical_status': 'todo',
  'task.canonical_priority': 'medium',
  'task.canonical_issue_type': 'story',
  'task.repo_url': 'https://git.example.com/repo.git',
};
const ctxHelperWith = (mode: 'local' | 'cloud') =>
  ({ execMode: () => mode, taskPromptVars: () => TASK_VARS }) as unknown as FlowContextHelper;

const makeRunner = (usage?: { model: string; inputTokens: number; outputTokens: number; costCents: number }) =>
  ({
    executeRun: vi.fn().mockResolvedValue({
      result: { status: 'finished', result: 'fixed the pipeline' },
      ...(usage ? { usage } : {}),
    }),
    startAgent: vi.fn(),
  }) as unknown as AgentRunner;

const makeSupport = () => {
  const tx = {};
  const saved: { kind: string; content: string; meta?: unknown; tx: unknown }[] = [];
  const support = {
    emit: vi.fn().mockResolvedValue(undefined),
    emitLifecycle: vi.fn().mockResolvedValue(undefined),
    transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) => fn(tx)),
    saveArtifact: vi.fn(
      async (
        _nodeId: string,
        _flowId: string,
        kind: string,
        content: string,
        meta?: unknown,
        _status?: string,
        tx?: unknown
      ) => {
        saved.push({ kind, content, meta, tx });
        return { id: `art_${saved.length}`, version: saved.length };
      }
    ),
  } as unknown as NodeSupport;
  return { support, saved, tx };
};

const makeGitHosts = () =>
  ({
    forRepo: vi.fn().mockResolvedValue({
      listPipelineJobs: vi.fn().mockResolvedValue([{ id: 10, name: 'test', status: 'failed', manual: false }]),
      getJobTrace: vi.fn().mockResolvedValue('test failed'),
    }),
  }) as unknown as GitHostResolver;

const fixArgs = {
  ctx,
  node,
  input: PipelineInput.parse({ prompt: 'Fix the failing pipeline' }),
  config: {},
  pipelineId: 42,
  mrBranch: 'fix/pipeline',
  attempt: 1,
  maxFixAttempts: 3,
  label: 'pipeline',
};

describe('GateFixRunner usage artifacts', () => {
  it('persists fix output and usage in the same transaction', async () => {
    const { support, saved, tx } = makeSupport();
    const runner = makeRunner({
      model: 'claude-sonnet-4',
      inputTokens: 500,
      outputTokens: 100,
      costCents: 4,
    });
    const gate = new GateFixRunner(
      support,
      runner,
      ctxHelperWith('cloud'),
      makeGitHosts()
    );

    await gate.fix(fixArgs);

    expect(saved.map(artifact => artifact.kind)).toEqual(['fix', 'usage']);
    expect(saved[0]).toMatchObject({
      content: 'fixed the pipeline',
      meta: { pipelineId: 42, attempt: 1 },
      tx,
    });
    expect(saved[1]).toMatchObject({ tx });
    expect(JSON.parse(saved[1]?.content ?? '{}')).toEqual({
      model: 'claude-sonnet-4',
      inputTokens: 500,
      outputTokens: 100,
      costCents: 4,
    });
  });

  it('does not create a usage artifact for a duration-only capture', async () => {
    const { support, saved } = makeSupport();
    const gate = new GateFixRunner(
      support,
      makeRunner(),
      ctxHelperWith('cloud'),
      makeGitHosts()
    );

    await gate.fix(fixArgs);

    expect(saved.map(artifact => artifact.kind)).toEqual(['fix']);
  });
});

describe('GateFixRunner fix prompt (pipeline-external-watch.md F2/F7/F8)', () => {
  /** The default-template run (no verbatim override) — the prompts.resolve path. */
  const templateArgs = {
    ...fixArgs,
    input: PipelineInput.parse({ prompt: null, message: null }),
  };

  /** Spy on the one assembly path and restore it after the test. */
  const spyResolve = () => {
    const spy = vi.spyOn(prompts, 'resolve');
    return { spy, restore: () => spy.mockRestore() };
  };

  it('a local-mode fix run instructs fetching origin before checking the branch out (F2)', async () => {
    const { support } = makeSupport();
    const { spy, restore } = spyResolve();
    const gate = new GateFixRunner(
      support,
      makeRunner(),
      ctxHelperWith('local'),
      makeGitHosts()
    );

    try {
      await gate.fix(templateArgs);

      const [, vars] = spy.mock.calls[0] ?? [];
      expect(vars?.['run.checkoutNote']).toBe('Start by fetching origin and checking out branch fix/pipeline.');
      expect(vars?.['run.branch']).toBe('fix/pipeline');
      expect(vars?.['ci.pipelineId']).toBe('42');
      expect(vars?.['dev.message']).toBe('');
      for (const name of TASK_PROMPT_VAR_NAMES) {
        expect(vars?.[name], name).toBeTypeOf('string');
        expect(vars?.[name], name).not.toBe('');
      }
    } finally {
      restore();
    }
  });

  it('a cloud-mode fix run carries no checkout instruction (F3)', async () => {
    const { support } = makeSupport();
    const { spy, restore } = spyResolve();
    const gate = new GateFixRunner(
      support,
      makeRunner(),
      ctxHelperWith('cloud'),
      makeGitHosts()
    );

    try {
      await gate.fix(templateArgs);

      const [, vars] = spy.mock.calls[0] ?? [];
      expect(vars?.['run.checkoutNote']).toBe('');
    } finally {
      restore();
    }
  });

  it('the assembled fix prompt carries the push-failure vocabulary (F7 rebase / F8 denied)', async () => {
    const { support } = makeSupport();
    const { spy, restore } = spyResolve();
    const gate = new GateFixRunner(
      support,
      makeRunner(),
      ctxHelperWith('cloud'),
      makeGitHosts()
    );

    try {
      await gate.fix(templateArgs);

      const final = spy.mock.results[0]?.value as string;
      // F7: the remote-ahead repair is the agent's own, inside its run
      expect(final).toContain('rebase branch fix/pipeline onto its remote once');
      expect(final).toContain('resolve any conflicts, commit and push again');
      // F8: a denied push is reported as the run's failure, never silent
      expect(final).toContain('end the run unsuccessful naming the rejection reason');
      expect(final).toContain('never claim success when nothing landed');
    } finally {
      restore();
    }
  });
});
