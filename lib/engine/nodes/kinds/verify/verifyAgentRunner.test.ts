import { describe, expect, it, vi } from 'vitest';
import type { NodeRow } from '../../../../db/rows';
import type { AgentRunner } from '../../../harness/harnessExports';
import type { FlowContextHelper } from '../../shared/runContext/flowContextHelper';
import type { FlowCtx } from '../../shared/runContext/types/flowContext';
import type { NodeSupport } from '../../shared/nodeSupport';

await import('../../registry');
const { VerifyAgentRunner } = await import('./verifyAgentRunner');
const { prompts } = await import('../../../prompts/promptLibrary');
const { TASK_PROMPT_VAR_NAMES } = await import('../../../prompts/vars/promptVars');
const { RunSupersededError } = await import('../../../errors/runSupersededError');
const { AgentOutputError } = await import('../../shared/agent/outputError/outputErrorExports');
const { AgentReplySignal } = await import('../../shared/agent/replyEnvelope/replyEnvelopeExports');
const { AGENT_OUTPUT_ERROR } = await import('../../shared/agent/outputError/constants');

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
  'task.summary': 'verify agent test',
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

const makeRunner = (responseText: string, usage?: { model: string; inputTokens: number; outputTokens: number; costCents: number }) => {
  const startAgent = vi.fn().mockResolvedValue({ agentId: 'agent_1', runId: 'run_1' });
  const executeRun = vi.fn(async (_ctx: unknown, _nodeId: string, start: () => Promise<unknown>) => {
    await start();
    return {
      result: { status: 'finished', result: responseText },
      ...(usage ? { usage } : {}),
    };
  });
  return { runner: { executeRun, startAgent } as unknown as AgentRunner, startAgent, executeRun };
};

const makeSupport = () => {
  const saved: { kind: string; content: string; meta?: unknown; tx?: unknown }[] = [];
  const support = {
    emit: vi.fn().mockResolvedValue(undefined),
    emitLifecycle: vi.fn().mockResolvedValue(undefined),
    transaction: vi.fn(),
    saveArtifact: vi.fn(
      async (
        _nodeId: string,
        _flowId: string,
        kind: string,
        content: string,
        meta?: unknown
      ) => {
        saved.push({ kind, content, meta });
        return { id: `art_${saved.length}`, version: saved.length };
      }
    ),
  } as unknown as NodeSupport;
  return { support, saved };
};

const verdictJson = {
  passed: false,
  summary: 'the checkout flow errors on empty cart',
  findings: [
    {
      severity: 'blocker',
      area: 'checkout',
      description: 'empty cart submit throws a 500',
      evidence: 'POST /checkout returned 500 (sandbox_http)',
    },
  ],
  report: {},
};
const verdictText = JSON.stringify(verdictJson, null, 2);

const verifyArgs = {
  ctx,
  node,
  branch: 'bugfix/T-1-flow1',
  baseUrl: 'http://127.0.0.1:32123',
  model: null,
  promptBody: null,
  label: 'Verify',
};

describe('VerifyAgentRunner verification runs (the VerifyFixRunner analog)', () => {
  it('assembles the prompt from the vars — default body path (prompts.resolve)', async () => {
    const { support } = makeSupport();
    const { runner, startAgent } = makeRunner(verdictText);
    const spy = vi.spyOn(prompts, 'resolve');
    const verifier = new VerifyAgentRunner(support, runner, ctxHelperWith());

    try {
      await verifier.verify(verifyArgs);

      const [, vars] = spy.mock.calls[0] ?? [];
      expect(vars?.['run.branch']).toBe('bugfix/T-1-flow1');
      expect(vars?.['sb.baseUrl']).toBe('http://127.0.0.1:32123');
      for (const name of TASK_PROMPT_VAR_NAMES) {
        expect(vars?.[name], name).toBeTypeOf('string');
        expect(vars?.[name], name).not.toBe('');
      }
      const final = spy.mock.results[0]?.value as string;
      // the editable body's brief + the locked verifier discipline
      expect(final).toContain('Verify the implementation of');
      expect(final).toContain('You are the VERIFIER, not the fixer');
      expect(final).toContain('on branch bugfix/T-1-flow1');
      expect(final).toContain('sandbox at http://127.0.0.1:32123');
      expect(startAgent).toHaveBeenCalledWith(
        ctx,
        expect.objectContaining({ mode: 'agent', name: 'Verify verification T-1' })
      );
    } finally {
      spy.mockRestore();
    }
  });

  it('a set promptBody switches to assemblePrompt with { body } — the knob text rides, the locked rules stay', async () => {
    const { support } = makeSupport();
    const { runner } = makeRunner(verdictText);
    const resolveSpy = vi.spyOn(prompts, 'resolve');
    const assembleSpy = vi.spyOn(prompts, 'assemblePrompt');
    const verifier = new VerifyAgentRunner(support, runner, ctxHelperWith());

    try {
      await verifier.verify({ ...verifyArgs, promptBody: 'Verify ONLY the login page. Be strict.' });

      const [, vars, opts] = assembleSpy.mock.calls[0] ?? [];
      expect(vars?.['run.branch']).toBe('bugfix/T-1-flow1');
      expect(opts?.body).toBe('Verify ONLY the login page. Be strict.');
      const final = assembleSpy.mock.results[0]?.value?.final as string;
      expect(final).toContain('Verify ONLY the login page. Be strict.');
      // the locked rules block still rides on the body-override path
      expect(final).toContain('You are the VERIFIER, not the fixer');
      expect(final).toContain('ground every claim in something you observed');
      expect(resolveSpy).not.toHaveBeenCalled();
    } finally {
      resolveSpy.mockRestore();
      assembleSpy.mockRestore();
    }
  });

  it('passes the model through to startAgent — null stays null', async () => {
    const { support } = makeSupport();
    const { runner, startAgent } = makeRunner(verdictText);
    const verifier = new VerifyAgentRunner(support, runner, ctxHelperWith());

    await verifier.verify({ ...verifyArgs, model: 'claude-opus-4' });

    expect(startAgent).toHaveBeenCalledWith(
      ctx,
      expect.objectContaining({ model: 'claude-opus-4' })
    );

    const { runner: runner2, startAgent: startAgent2 } = makeRunner(verdictText);
    const verifier2 = new VerifyAgentRunner(support, runner2, ctxHelperWith());
    await verifier2.verify(verifyArgs);
    expect(startAgent2).toHaveBeenCalledWith(
      ctx,
      expect.objectContaining({ model: null })
    );
  });

  it('a finished run with a valid verdict JSON returns the parsed verdict (defaults filled)', async () => {
    const { support } = makeSupport();
    const { runner } = makeRunner(JSON.stringify({ passed: true, summary: 'all good' }));
    const verifier = new VerifyAgentRunner(support, runner, ctxHelperWith());

    const { verdict } = await verifier.verify(verifyArgs);

    expect(verdict.passed).toBe(true);
    expect(verdict.summary).toBe('all good');
    expect(verdict.findings).toEqual([]);
    expect(verdict.report).toEqual({});
  });

  it('a plain prose response throws AgentOutputError code no_json', async () => {
    const { support } = makeSupport();
    const { runner } = makeRunner('Everything looks fine to me.');
    const verifier = new VerifyAgentRunner(support, runner, ctxHelperWith());

    const err = await verifier.verify(verifyArgs).catch(e => e);
    expect(err).toBeInstanceOf(AgentOutputError);
    expect(err.code).toBe(AGENT_OUTPUT_ERROR.NO_JSON);
    expect(err.message).toContain('the verification agent must return the verdict JSON');
  });

  it('a verdict missing passed throws AgentOutputError code schema_mismatch carrying the issue paths', async () => {
    const { support } = makeSupport();
    const { runner } = makeRunner(JSON.stringify({ summary: 'missing the verdict', findings: [], report: {} }));
    const verifier = new VerifyAgentRunner(support, runner, ctxHelperWith());

    const err = await verifier.verify(verifyArgs).catch(e => e);
    expect(err).toBeInstanceOf(AgentOutputError);
    expect(err.code).toBe(AGENT_OUTPUT_ERROR.SCHEMA_MISMATCH);
    expect(err.detail.issues).toEqual([
      expect.objectContaining({ path: 'passed', message: expect.any(String) }),
    ]);
  });

  it('the agent error envelope throws AgentOutputError code agent_reported with the reason as the message', async () => {
    const { support } = makeSupport();
    const { runner } = makeRunner(
      JSON.stringify({ output_error: { code: 'missing_input', reason: 'the task context was empty' } })
    );
    const verifier = new VerifyAgentRunner(support, runner, ctxHelperWith());

    const err = await verifier.verify(verifyArgs).catch(e => e);
    expect(err).toBeInstanceOf(AgentOutputError);
    expect(err.code).toBe(AGENT_OUTPUT_ERROR.AGENT_REPORTED);
    expect(err.message).toContain('the task context was empty');
  });

  it('the reply envelope throws AgentReplySignal', async () => {
    const { support } = makeSupport();
    const { runner } = makeRunner(
      JSON.stringify({ reply: { message: 'Which environment should I verify against?' } })
    );
    const verifier = new VerifyAgentRunner(support, runner, ctxHelperWith());

    const err = await verifier.verify(verifyArgs).catch(e => e);
    expect(err).toBeInstanceOf(AgentReplySignal);
    expect(err.message).toContain('Which environment should I verify against?');
  });

  it('usage present saves the USAGE artifact — a plain single-row write, no transaction', async () => {
    const { support, saved } = makeSupport();
    const { runner } = makeRunner(verdictText, {
      model: 'claude-sonnet-4',
      inputTokens: 500,
      outputTokens: 100,
      costCents: 4,
    });
    const verifier = new VerifyAgentRunner(support, runner, ctxHelperWith());

    await verifier.verify(verifyArgs);

    expect(saved.map(artifact => artifact.kind)).toEqual(['usage']);
    expect(saved[0]?.tx).toBeUndefined();
    expect(support.transaction).not.toHaveBeenCalled();
    expect(JSON.parse(saved[0]?.content ?? '{}')).toEqual({
      model: 'claude-sonnet-4',
      inputTokens: 500,
      outputTokens: 100,
      costCents: 4,
    });
  });

  it('no usage → no artifact at all', async () => {
    const { support, saved } = makeSupport();
    const { runner } = makeRunner(verdictText);
    const verifier = new VerifyAgentRunner(support, runner, ctxHelperWith());

    await verifier.verify(verifyArgs);

    expect(saved).toEqual([]);
  });

  it('a rejected executeRun propagates (non-finished runs are the executeRun seam)', async () => {
    const { support } = makeSupport();
    const executeRun = vi.fn().mockRejectedValue(new Error('run failed: tool exploded'));
    const runner = { executeRun, startAgent: vi.fn() } as unknown as AgentRunner;
    const verifier = new VerifyAgentRunner(support, runner, ctxHelperWith());

    await expect(verifier.verify(verifyArgs)).rejects.toThrow('run failed: tool exploded');
  });

  it('a superseded rejection propagates — the node ends the loop, this runner does not swallow it', async () => {
    const { support, saved } = makeSupport();
    const startAgent = vi.fn();
    const executeRun = vi.fn().mockRejectedValue(new RunSupersededError('node_1', 'cancelled', 'run_9'));
    const runner = { executeRun, startAgent } as unknown as AgentRunner;
    const verifier = new VerifyAgentRunner(support, runner, ctxHelperWith());

    await expect(verifier.verify(verifyArgs)).rejects.toBeInstanceOf(RunSupersededError);

    expect(saved).toEqual([]);
    expect(startAgent).not.toHaveBeenCalled();
  });
});
