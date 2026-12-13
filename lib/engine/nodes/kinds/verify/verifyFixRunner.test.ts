import { describe, expect, it, vi } from 'vitest';
import { EVENT_CODE } from '@/constants/eventCodes';
import type { NodeRow } from '../../../../db/rows';
import type { AgentRunner } from '../../../harness/harnessExports';
import type { FlowContextHelper } from '../../shared/runContext/flowContextHelper';
import type { FlowCtx } from '../../shared/runContext/types/flowContext';
import type { NodeSupport } from '../../shared/nodeSupport';

await import('../../registry');
const { VerifyFixRunner } = await import('./verifyFixRunner');
const { prompts } = await import('../../../prompts/promptLibrary');
const { TASK_PROMPT_VAR_NAMES } = await import('../../../prompts/vars/promptVars');
const { RunSupersededError } = await import('../../../errors/runSupersededError');

const ctx = {
  flow: { id: 'flow_1' },
  task: { key: 'T-1' },
} as unknown as FlowCtx;

const node = { id: 'node_1', nodeKey: 'verify_1' } as unknown as NodeRow;

/** The full task vocabulary the shared builder provides at this call site. */
const TASK_VARS = {
  'task.context': 'T-1 context',
  'task.type': 'story',
  'task.key': 'T-1',
  'task.summary': 'verify fix test',
  'task.description': 'verify task description',
  'task.status': 'open',
  'task.priority': 'P2',
  'task.issue_type': 'story',
  'task.canonical_status': 'todo',
  'task.canonical_priority': 'medium',
  'task.canonical_issue_type': 'story',
  'task.repo_url': 'https://git.example.com/repo.git',
};
const ctxHelperWith = () => ({ taskPromptVars: () => TASK_VARS }) as unknown as FlowContextHelper;

const makeRunner = (usage?: { model: string; inputTokens: number; outputTokens: number; costCents: number }) => {
  const startAgent = vi.fn().mockResolvedValue({ agentId: 'agent_1', runId: 'run_1' });
  const executeRun = vi.fn(async (_ctx: unknown, _nodeId: string, start: () => Promise<unknown>) => {
    await start();
    return {
      result: { status: 'finished', result: 'fixed the failing check' },
      ...(usage ? { usage } : {}),
    };
  });
  return { runner: { executeRun, startAgent } as unknown as AgentRunner, startAgent };
};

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

const fixArgs = {
  ctx,
  node,
  branch: 'bugfix/T-1-flow1',
  report: { failures: 3, total: 12 },
  verifyCommand: 'npm run test:e2e',
  baseUrl: 'http://127.0.0.1:32123',
  attempt: 1,
  maxFixAttempts: 2,
  label: 'Verify',
  verifyMode: 'command' as const,
};

describe('VerifyFixRunner fix runs (the GateFixRunner analog)', () => {
  it('emits the cycle lifecycle, starts the agent on the verify branch, and persists fix + usage in the same transaction', async () => {
    const { support, saved, tx } = makeSupport();
    const { runner, startAgent } = makeRunner({
      model: 'claude-sonnet-4',
      inputTokens: 500,
      outputTokens: 100,
      costCents: 4,
    });
    const fixer = new VerifyFixRunner(support, runner, ctxHelperWith());

    await fixer.fix(fixArgs);

    expect(support.emitLifecycle).toHaveBeenCalledWith(
      'flow_1',
      'node_1',
      'verification failed. Fix run 1/2',
      { attempt: 1 },
      undefined,
      { code: EVENT_CODE.VERIFY_FIX_STARTED }
    );
    expect(startAgent).toHaveBeenCalledWith(
      ctx,
      expect.objectContaining({
        mode: 'agent',
        name: 'Verify fix T-1',
        startingRef: 'bugfix/T-1-flow1',
      })
    );
    expect(saved.map(artifact => artifact.kind)).toEqual(['fix', 'usage']);
    expect(saved[0]).toMatchObject({
      content: 'fixed the failing check',
      meta: { attempt: 1 },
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
    const { runner } = makeRunner();
    const fixer = new VerifyFixRunner(support, runner, ctxHelperWith());

    await fixer.fix(fixArgs);

    expect(saved.map(artifact => artifact.kind)).toEqual(['fix']);
  });

  it('assembles the prompt from the failed report, the base URL and the verify command', async () => {
    const { support } = makeSupport();
    const { runner } = makeRunner();
    const spy = vi.spyOn(prompts, 'resolve');
    const fixer = new VerifyFixRunner(support, runner, ctxHelperWith());

    try {
      await fixer.fix(fixArgs);

      const [, vars] = spy.mock.calls[0] ?? [];
      expect(vars?.['run.branch']).toBe('bugfix/T-1-flow1');
      expect(vars?.['sb.baseUrl']).toBe('http://127.0.0.1:32123');
      expect(vars?.['sb.verifyCommand']).toBe('npm run test:e2e');
      expect(String(vars?.['sb.report'])).toContain('"failures": 3');
      for (const name of TASK_PROMPT_VAR_NAMES) {
        expect(vars?.[name], name).toBeTypeOf('string');
        expect(vars?.[name], name).not.toBe('');
      }
      const final = spy.mock.results[0]?.value as string;
      // the editable body's discipline + the locked rules' honesty contract
      expect(final).toContain('Reproduce the failure using the sandbox tools');
      expect(final).toContain('restart the app and re-run the verify command');
      expect(final).toContain('failed on branch bugfix/T-1-flow1');
      expect(final).toContain('never claim success while the verification still fails');
      // the locked data block carries the failed report JSON
      expect(final).toContain('"failures": 3');
    } finally {
      spy.mockRestore();
    }
  });

  it('propagates a superseded run — nothing is persisted, the agent never starts (the node loop ends on it)', async () => {
    const { support, saved } = makeSupport();
    const startAgent = vi.fn();
    const executeRun = vi.fn().mockRejectedValue(new RunSupersededError('node_1', 'cancelled', 'run_9'));
    const runner = { executeRun, startAgent } as unknown as AgentRunner;
    const fixer = new VerifyFixRunner(support, runner, ctxHelperWith());

    await expect(fixer.fix(fixArgs)).rejects.toBeInstanceOf(RunSupersededError);

    expect(saved).toEqual([]);
    expect(startAgent).not.toHaveBeenCalled();
  });

  it('verifyMode=agent resolves verify_fix_agent — the agent-mode discipline rides, the command instruction does not', async () => {
    const { support } = makeSupport();
    const { runner } = makeRunner();
    const spy = vi.spyOn(prompts, 'resolve');
    const fixer = new VerifyFixRunner(support, runner, ctxHelperWith());

    try {
      await fixer.fix({ ...fixArgs, verifyMode: 'agent' });

      const [key, vars] = spy.mock.calls[0] ?? [];
      expect(key).toBe('verify_fix_agent');
      // the verdict (summary, findings, report) rides {{sb.report}}
      expect(String(vars?.['sb.report'])).toContain('"failures": 3');
      const final = spy.mock.results[0]?.value as string;
      expect(final).toContain('the verifier runs again after your fix');
      expect(final).toContain('Failed verification verdict (summary, findings and report)');
      // the command-mode vocabulary stays out — the loop re-verifies
      expect(final).not.toContain('re-run the verify command');
      expect(final).not.toContain('sb.verifyCommand');
    } finally {
      spy.mockRestore();
    }
  });

  it('verifyMode=command still resolves verify_fix', async () => {
    const { support } = makeSupport();
    const { runner } = makeRunner();
    const spy = vi.spyOn(prompts, 'resolve');
    const fixer = new VerifyFixRunner(support, runner, ctxHelperWith());

    try {
      await fixer.fix(fixArgs);

      expect(spy.mock.calls[0]?.[0]).toBe('verify_fix');
    } finally {
      spy.mockRestore();
    }
  });
});
