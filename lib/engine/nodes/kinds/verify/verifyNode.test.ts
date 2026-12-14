import { describe, expect, it, vi } from 'vitest';
import type { AgentRunResult } from '../../../ports/agentPort';
import type { FlowCtx } from '../../shared/runContext/types/flowContext';
import type { FlowContextHelper } from '../../shared/runContext/flowContextHelper';
import type { NodeSupport } from '../../shared/nodeSupport';
import type { SandboxManager } from '../../../runtime/sandboxes/sandboxManager';
import type { WorktreeManager } from '../../../runtime/worktreeLifecycle/worktreeManager';
import type { ExecResult } from '../../../runtime/sandboxes/types/sandboxTypes';
import type { NodeRow } from '../../../../db/rows';
import type { VerifyFixRunner } from './verifyFixRunner';
import type { VerifyAgentRunner } from './verifyAgentRunner';
import type { VerifyAgentVerdict } from './schema';
import { RunSupersededError } from '../../../errors/runSupersededError';
import { VERIFY_OUTPUT_PATH } from './constants/verifyVocabulary';

// registry first — it pulls the node kinds (and the prompt assemblies the fix
// runner reaches through the node) in ahead of everything else; the direct
// kind import then hits a live module (resolveNode.test.ts's pattern)
await import('../../registry');
const { VerifyNode } = await import('./verifyNode');
const { AgentOutputError } = await import('../../shared/agent/outputError/outputErrorExports');
const { AgentReplySignal } = await import('../../shared/agent/replyEnvelope/replyEnvelopeExports');
const { AGENT_OUTPUT_ERROR } = await import('../../shared/agent/outputError/constants');

// ── harness (the gateFixRunner.test.ts style: constructor-injected fakes) ────
// The node's seams are its constructor services — a fake NodeSupport, a fake
// SandboxManager and a fake WorktreeManager flow through the same DI surface
// the pinned singletons occupy in production.

const ctx = { flow: { id: 'flow-1', mrBranch: null } } as unknown as FlowCtx;
const ctxHelper = { buildBranch: vi.fn().mockReturnValue('feature/T-1-flow1') } as unknown as FlowContextHelper;
const nodeRow = {
  id: 'node-1',
  nodeKey: 'verify_1',
  attemptId: null,
  status: 'cancelled',
  output: null,
} as unknown as NodeRow;
const binding = { sandboxId: 'sbx_1', containerName: 'devflow-sbx-1', baseUrl: 'http://127.0.0.1:32123', reused: false };
const WORKTREE_DIR = '/worktrees/flow-1';

const execResult = (overrides: Partial<ExecResult> = {}): ExecResult => ({
  exitCode: 0,
  stdout: '',
  stderr: '',
  timedOut: false,
  durationMs: 2,
  ...overrides,
});

/** A fake NodeSupport covering exactly the surface run()/applyOutcome touch. */
const makeSupport = (progressMeta: Record<string, unknown> | null = null) => {
  const support = {
    nodeByKey: vi.fn().mockResolvedValue(nodeRow),
    setNode: vi.fn().mockResolvedValue(undefined),
    requiresApproval: vi.fn().mockResolvedValue(false),
    emit: vi.fn().mockResolvedValue(undefined),
    emitLifecycle: vi.fn().mockResolvedValue(undefined),
    transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) => fn({})),
    saveArtifact: vi.fn().mockResolvedValue({ id: 'art_1', version: 1 }),
    latestArtifact: vi.fn().mockResolvedValue(
      progressMeta == null ? null : { id: 'art_prog', version: 1, content: '', meta: progressMeta }
    ),
    publishOutcome: vi.fn().mockResolvedValue(undefined),
    lastAgentId: vi.fn().mockResolvedValue(null),
    heartbeatLeases: vi.fn().mockResolvedValue(undefined),
  } as unknown as NodeSupport;
  return { support, latestArtifact: support.latestArtifact as unknown as ReturnType<typeof vi.fn> };
};

const makeSandboxes = () => {
  const sandboxes = {
    ensureNodeSandbox: vi.fn().mockResolvedValue(binding),
    execInNode: vi.fn().mockResolvedValue(execResult()),
    restartNode: vi.fn().mockResolvedValue(undefined),
    awaitNodeHealthy: vi.fn().mockResolvedValue(undefined),
    destroyNodeSandbox: vi.fn().mockResolvedValue(undefined),
  };
  return { sandboxes: sandboxes as unknown as SandboxManager, ...sandboxes };
};

const makeWorktrees = (dir: string | null = WORKTREE_DIR) => {
  const worktrees = {
    ensureFlowWorktree: vi.fn().mockResolvedValue({ dir, setupNote: null }),
  };
  return { worktrees: worktrees as unknown as WorktreeManager, ensureFlowWorktree: worktrees.ensureFlowWorktree };
};

/** A fake VerifyFixRunner — records the fix call, optionally rejecting (the supersede case). */
const makeFixRunner = (rejectWith?: Error) => {
  const fix = vi.fn(rejectWith ? () => Promise.reject(rejectWith) : () => Promise.resolve(undefined));
  return { fixRunner: { fix } as unknown as VerifyFixRunner, fix };
};

/** The persisted verify_progress metas in write order — the fix loop's phase trail. */
const progressMetasOf = (
  support: NodeSupport
): Array<{ phase?: string; fixes?: number | null; deadlineAt?: number | null }> =>
  ((support.saveArtifact as unknown as ReturnType<typeof vi.fn>).mock.calls as unknown as Parameters<
    NodeSupport['saveArtifact']
  >[])
    .filter(([, , kind]) => kind === 'verify_progress')
    .map(([, , , , meta]) => meta as { phase?: string; fixes?: number | null; deadlineAt?: number | null });

/** A fake VerifyAgentRunner — records the verify calls and returns a
 *  configurable verdict per call, or throws (the typed catch-path cases). */
const makeAgentVerifier = (results: Array<VerifyAgentVerdict | Error>) => {
  let call = 0;
  const verify = vi.fn(async () => {
    const next = results[Math.min(call, results.length - 1)];
    call++;
    if (next instanceof Error) throw next;
    return { verdict: next };
  });
  return { agentRunner: { verify } as unknown as VerifyAgentRunner, verify };
};

const makeNode = (
  config: Record<string, unknown>,
  parts: {
    support: NodeSupport;
    sandboxes: SandboxManager;
    worktrees: WorktreeManager;
    fixRunner?: VerifyFixRunner;
    agentRunner?: VerifyAgentRunner;
  }
) =>
  new VerifyNode({ id: 'nt_verify_1', name: 'Verify', description: null, config }, 'verify_1', {
    support: parts.support,
    ctxHelper,
    sandboxManager: parts.sandboxes,
    worktreeManager: parts.worktrees,
    verifyFixRunner: parts.fixRunner,
    verifyAgentRunner: parts.agentRunner,
  });

/** The full happy-path config (defaults filled by VerifyDefSchema). */
const baseConfig = { verify_command: 'npm run test:e2e' };

describe('VerifyNode.run', () => {
  it('fails with no verify_command configured, before touching the worktree or sandbox', async () => {
    const { support } = makeSupport();
    const { sandboxes, ensureNodeSandbox } = makeSandboxes();
    const { worktrees, ensureFlowWorktree } = makeWorktrees();
    const node = makeNode({}, { support, sandboxes, worktrees });

    const outcome = await node.run(ctx, { task: 'T-1' }, {});

    expect(outcome.status).toBe('failed');
    expect(outcome.reply).toContain('no verify_command configured');
    expect(ensureFlowWorktree).not.toHaveBeenCalled();
    expect(ensureNodeSandbox).not.toHaveBeenCalled();
  });

  it('fails naming local-mode only when the worktree binding has no dir (cloud mode)', async () => {
    const { support } = makeSupport();
    const { sandboxes, ensureNodeSandbox } = makeSandboxes();
    const { worktrees, ensureFlowWorktree } = makeWorktrees(null);
    const node = makeNode(baseConfig, { support, sandboxes, worktrees });

    const outcome = await node.run(ctx, { task: 'T-1' }, baseConfig);

    expect(outcome.status).toBe('failed');
    expect(outcome.reply).toContain('local-mode only');
    expect(ensureFlowWorktree).toHaveBeenCalled();
    expect(ensureNodeSandbox).not.toHaveBeenCalled();
  });

  it('happy path: provisions from config, execs with the DEVFLOW env, publishes the parsed report, destroys the sandbox', async () => {
    process.env.VERIFY_NODE_TEST_PROBE = 'probe-value';
    try {
      const { support } = makeSupport();
      const { sandboxes, ensureNodeSandbox, execInNode, destroyNodeSandbox } = makeSandboxes();
      const { worktrees, ensureFlowWorktree } = makeWorktrees();
      const input = { branchName: 'feat/verify', summary: 'check it' };
      execInNode
        .mockResolvedValueOnce(execResult()) // T15: the stale-report clear (rm -f)
        .mockResolvedValueOnce(execResult()) // the verify command
        .mockResolvedValueOnce(execResult({ stdout: '{"failures":0,"total":12}\n' })); // the report cat
      const happyConfig = {
        ...baseConfig,
        env: ['VERIFY_NODE_TEST_PROBE'],
        output_schema: { type: 'object', properties: { failures: { type: 'number' }, total: { type: 'number' } } },
      };
      const node = makeNode(happyConfig, { support, sandboxes, worktrees });

      const outcome = await node.run(ctx, input, happyConfig);

      // the worktree resolved from the input's branch
      expect(ensureFlowWorktree).toHaveBeenCalledWith(ctx, 'feat/verify', { nodeId: 'node-1' });
      // the spec built from the config + worktree (defaults from VerifyDefSchema);
      // T11: the run's attempt token rides the ensure so the row is stamped with it
      expect(ensureNodeSandbox).toHaveBeenCalledWith({
        ctx,
        nodeId: 'node-1',
        attemptId: null,
        healthPath: '/',
        healthTimeoutMs: 120_000,
        spec: {
          image: 'node:22',
          worktreeDir: WORKTREE_DIR,
          containerPort: 3000,
          runCommand: ['npm', 'run', 'dev'],
          installCommand: null,
          env: { PATH: process.env.PATH ?? '', HOME: process.env.HOME ?? '', VERIFY_NODE_TEST_PROBE: 'probe-value' },
          cpus: 2,
          memoryMb: 2048,
        },
      });
      // T15: the stale report is cleared BEFORE the attempt runs
      expect(execInNode).toHaveBeenNthCalledWith(1, { nodeId: 'node-1', command: ['rm', '-f', VERIFY_OUTPUT_PATH] });
      // the verify command ran with the input + output paths riding the exec env
      expect(execInNode).toHaveBeenNthCalledWith(2, {
        nodeId: 'node-1',
        command: ['sh', '-lc', 'npm run test:e2e'],
        opts: {
          env: { DEVFLOW_INPUT: JSON.stringify(input), DEVFLOW_OUTPUT: VERIFY_OUTPUT_PATH },
          timeoutMs: expect.any(Number),
        },
      });
      expect(execInNode).toHaveBeenNthCalledWith(3, { nodeId: 'node-1', command: ['cat', VERIFY_OUTPUT_PATH] });

      expect(outcome.status).toBe('done');
      expect(outcome.output).toEqual({
        passed: true,
        sandboxId: 'sbx_1',
        baseUrl: 'http://127.0.0.1:32123',
        report: { failures: 0, total: 12 },
      });
      // the report artifact rides the terminal batch
      const savedCalls = (support.saveArtifact as unknown as ReturnType<typeof vi.fn>).mock.calls as unknown as Parameters<
        NodeSupport['saveArtifact']
      >[];
      expect(
        savedCalls.some(
          ([, , kind, , meta]) => kind === 'verify_report' && (meta as { exitCode?: number } | undefined)?.exitCode === 0
        )
      ).toBe(true);
      // the sandbox is destroyed even on success, with the finished reason
      expect(destroyNodeSandbox).toHaveBeenCalledWith('node-1', { reason: 'verification finished' });
    } finally {
      delete process.env.VERIFY_NODE_TEST_PROBE;
    }
  });

  it('watch mode (max_fix_attempts 0): a failed command advances done with passed: false and the report — no fix run', async () => {
    const { support } = makeSupport();
    const { fixRunner, fix } = makeFixRunner();
    const { sandboxes, execInNode, destroyNodeSandbox } = makeSandboxes();
    const { worktrees } = makeWorktrees();
    execInNode
      .mockResolvedValueOnce(execResult()) // T15: the stale-report clear (rm -f)
      .mockResolvedValueOnce(
        execResult({
          exitCode: 1,
          stderr: 'AssertionError: expected 5 to be 3\n    at Test.fn (test.js:2:3)\n',
        })
      );
    const node = makeNode(baseConfig, { support, sandboxes, worktrees, fixRunner });

    const outcome = await node.run(ctx, { task: 'T-1' }, baseConfig);

    // the honest verdict rides a DONE outcome — the chain advances (watch mode)
    expect(outcome.status).toBe('done');
    expect(outcome.output).toEqual({
      passed: false,
      sandboxId: 'sbx_1',
      baseUrl: 'http://127.0.0.1:32123',
      report: {},
    });
    expect(outcome.reply).toContain('verification failed');
    expect(outcome.reply).toContain('Watch mode');
    // the report artifact rides the terminal batch with the failing exit code
    const savedCalls = (support.saveArtifact as unknown as ReturnType<typeof vi.fn>).mock.calls as unknown as Parameters<
      NodeSupport['saveArtifact']
    >[];
    expect(
      savedCalls.some(
        ([, , kind, , meta]) => kind === 'verify_report' && (meta as { exitCode?: number } | undefined)?.exitCode === 1
      )
    ).toBe(true);
    // no fix run ever starts in watch mode
    expect(fix).not.toHaveBeenCalled();
    expect(destroyNodeSandbox).toHaveBeenCalledWith('node-1', { reason: 'verification finished' });
  });

  it('watch mode records a timed-out command the same way: done, passed: false, the killed exit code', async () => {
    const { support } = makeSupport();
    const { fixRunner, fix } = makeFixRunner();
    const { sandboxes, execInNode, destroyNodeSandbox } = makeSandboxes();
    const { worktrees } = makeWorktrees();
    execInNode
      .mockResolvedValueOnce(execResult()) // T15: the stale-report clear (rm -f)
      .mockResolvedValueOnce(execResult({ exitCode: 137, timedOut: true, durationMs: 30_000 }));
    const node = makeNode(baseConfig, { support, sandboxes, worktrees, fixRunner });

    const outcome = await node.run(ctx, { task: 'T-1' }, baseConfig);

    expect(outcome.status).toBe('done');
    expect((outcome.output as { passed?: boolean }).passed).toBe(false);
    expect(fix).not.toHaveBeenCalled();
    expect(destroyNodeSandbox).toHaveBeenCalledWith('node-1', { reason: 'verification finished' });
  });

  it('maps a report file with invalid JSON to the typed output_contract_violation path', async () => {
    const { support } = makeSupport();
    const { sandboxes, execInNode, destroyNodeSandbox } = makeSandboxes();
    const { worktrees } = makeWorktrees();
    execInNode
      .mockResolvedValueOnce(execResult()) // T15: the stale-report clear (rm -f)
      .mockResolvedValueOnce(execResult())
      .mockResolvedValueOnce(execResult({ stdout: 'not-json{' }));
    const node = makeNode(baseConfig, { support, sandboxes, worktrees });

    const outcome = await node.run(ctx, { task: 'T-1' }, baseConfig);

    expect(outcome.status).toBe('failed');
    expect(outcome.reply).toContain('did not contain valid JSON');
    expect(support.emit).toHaveBeenCalledWith(
      'flow-1',
      'node-1',
      'output_contract_violation',
      expect.stringContaining('did not contain valid JSON'),
      expect.objectContaining({ nodeKey: 'verify_1', issues: expect.arrayContaining([expect.stringContaining('valid JSON')]) })
    );
    expect(destroyNodeSandbox).toHaveBeenCalledWith('node-1', { reason: 'verify command produced an invalid report' });
  });

  it('fails with the publishing rule when a report is present but no output_schema is declared', async () => {
    const { support } = makeSupport();
    const { sandboxes, execInNode, destroyNodeSandbox } = makeSandboxes();
    const { worktrees } = makeWorktrees();
    execInNode
      .mockResolvedValueOnce(execResult()) // T15: the stale-report clear (rm -f)
      .mockResolvedValueOnce(execResult())
      .mockResolvedValueOnce(execResult({ stdout: '{"ok":true}' }));
    const node = makeNode(baseConfig, { support, sandboxes, worktrees });

    const outcome = await node.run(ctx, { task: 'T-1' }, baseConfig);

    expect(outcome.status).toBe('failed');
    expect(outcome.reply).toContain('declares no output_schema');
    expect(support.emit).toHaveBeenCalledWith(
      'flow-1',
      'node-1',
      'output_contract_violation',
      expect.stringContaining('no output_schema'),
      expect.objectContaining({ nodeKey: 'verify_1' })
    );
    expect(destroyNodeSandbox).toHaveBeenCalledWith('node-1', { reason: 'verify command produced an invalid report' });
  });

  it('fails with the typed violation when the report breaks the declared output_schema', async () => {
    const { support } = makeSupport();
    const { sandboxes, execInNode, destroyNodeSandbox } = makeSandboxes();
    const { worktrees } = makeWorktrees();
    const config = {
      ...baseConfig,
      output_schema: { type: 'object', properties: { failures: { type: 'number' } }, required: ['failures'] },
    };
    execInNode
      .mockResolvedValueOnce(execResult()) // T15: the stale-report clear (rm -f)
      .mockResolvedValueOnce(execResult())
      .mockResolvedValueOnce(execResult({ stdout: '{"total":12}' }));
    const node = makeNode(config, { support, sandboxes, worktrees });

    const outcome = await node.run(ctx, { task: 'T-1' }, config);

    expect(outcome.status).toBe('failed');
    expect(outcome.reply).toContain('failures');
    expect(support.emit).toHaveBeenCalledWith(
      'flow-1',
      'node-1',
      'output_contract_violation',
      expect.any(String),
      expect.objectContaining({
        nodeKey: 'verify_1',
        issues: expect.arrayContaining([expect.stringContaining('failures')]),
      })
    );
    expect(destroyNodeSandbox).toHaveBeenCalledWith('node-1', { reason: 'verify command produced an invalid report' });
  });

  it('T15: an elapsed durable deadline on resume fails WITHOUT provisioning, resets the progress, and the retry arms fresh and actually runs', async () => {
    const { support } = makeSupport({ phase: 'verifying', deadlineAt: Date.now() - 5_000, lastEvent: null, fixes: 1 });
    const { sandboxes, ensureNodeSandbox, destroyNodeSandbox } = makeSandboxes();
    const { worktrees } = makeWorktrees();
    const node = makeNode(baseConfig, { support, sandboxes, worktrees });

    const outcome = await node.run(ctx, { task: 'T-1' }, baseConfig);

    // the in-episode resume honors the original deadline: no re-arm, no provisioning
    expect(outcome.status).toBe('failed');
    expect(outcome.reply).toContain('verify timed out');
    expect(outcome.reply).toContain('Retry the verify node to start a fresh');
    expect(ensureNodeSandbox).not.toHaveBeenCalled();
    expect(destroyNodeSandbox).not.toHaveBeenCalled();
    // the timeout TERMINAL reset the progress — un-armed deadline + zeroed budget on disk
    const metas = progressMetasOf(support);
    const lastMeta = metas[metas.length - 1];
    expect(lastMeta).toMatchObject({ phase: 'provisioning', deadlineAt: null, fixes: 0 });

    // the retry the message promises now actually runs: seeded with the reset
    // progress it arms a fresh window, provisions, and verifies
    const second = makeSupport(lastMeta as unknown as Record<string, unknown>);
    const sandboxes2 = makeSandboxes();
    sandboxes2.execInNode
      .mockResolvedValueOnce(execResult()) // T15: rm -f
      .mockResolvedValueOnce(execResult()) // the verify command
      .mockResolvedValueOnce(execResult({ stdout: '' })); // the report cat (empty → {} report)
    const node2 = makeNode(baseConfig, { support: second.support, sandboxes: sandboxes2.sandboxes, worktrees });

    const rerun = await node2.run(ctx, { task: 'T-1' }, baseConfig);

    expect(rerun.status).toBe('done');
    expect(sandboxes2.ensureNodeSandbox).toHaveBeenCalled();
  });

  it('a passing terminal resets the progress — a redeploy of the done node arms a fresh window instead of loading the elapsed one', async () => {
    const { support } = makeSupport();
    const { sandboxes, execInNode } = makeSandboxes();
    const { worktrees } = makeWorktrees();
    execInNode
      .mockResolvedValueOnce(execResult()) // run 1: T15 rm -f
      .mockResolvedValueOnce(execResult()) // run 1: the verify command
      .mockResolvedValueOnce(execResult({ stdout: '{"failures":0,"total":12}\n' })); // run 1: the report cat
    const config = {
      ...baseConfig,
      output_schema: { type: 'object', properties: { failures: { type: 'number' }, total: { type: 'number' } } },
    };
    const node = makeNode(config, { support, sandboxes, worktrees });

    const first = await node.run(ctx, { task: 'T-1' }, config);

    expect(first.status).toBe('done');
    const metas = progressMetasOf(support);
    const lastMeta = metas[metas.length - 1];
    // the terminal reset: un-armed deadline + zeroed fix budget on disk
    expect(lastMeta).toMatchObject({ phase: 'provisioning', deadlineAt: null, fixes: 0 });

    // run 2 (the panel Redeploy of the done node): seeded with the reset
    // progress, it arms a fresh window and verifies again — no instant timeout
    const second = makeSupport(lastMeta as unknown as Record<string, unknown>);
    const sandboxes2 = makeSandboxes();
    sandboxes2.execInNode
      .mockResolvedValueOnce(execResult()) // T15: rm -f
      .mockResolvedValueOnce(execResult())
      .mockResolvedValueOnce(execResult({ stdout: '{"failures":0,"total":12}\n' }));
    const node2 = makeNode(config, { support: second.support, sandboxes: sandboxes2.sandboxes, worktrees });

    const rerun = await node2.run(ctx, { task: 'T-1' }, config);

    expect(rerun.status).toBe('done');
    expect(sandboxes2.ensureNodeSandbox).toHaveBeenCalled();
  });

  it('a fix cycle restarts the container and re-runs health + verify between attempts', async () => {
    const { support } = makeSupport();
    const { fixRunner, fix } = makeFixRunner();
    const { sandboxes, execInNode, restartNode, awaitNodeHealthy, destroyNodeSandbox } = makeSandboxes();
    const { worktrees } = makeWorktrees();
    // attempt 1 fails → fix → restart/health → attempt 2 passes
    execInNode
      .mockResolvedValueOnce(execResult()) // attempt 1: T15 rm -f (stale clear)
      .mockResolvedValueOnce(execResult({ exitCode: 1, stderr: 'boom' })) // attempt 1's verify — fails
      .mockResolvedValueOnce(execResult()) // attempt 2: T15 rm -f — attempt 1's report can never leak into attempt 2
      .mockResolvedValueOnce(execResult()) // attempt 2's verify — passes
      .mockResolvedValueOnce(execResult({ stdout: '{"failures":0,"total":12}\n' })); // the report cat
    const config = {
      ...baseConfig,
      max_fix_attempts: 1,
      output_schema: { type: 'object', properties: { failures: { type: 'number' }, total: { type: 'number' } } },
    };
    const node = makeNode(config, { support, sandboxes, worktrees, fixRunner });

    const outcome = await node.run(ctx, { task: 'T-1' }, config);

    // exactly one fix cycle, spent before the passing re-verify
    expect(fix).toHaveBeenCalledTimes(1);
    expect(fix).toHaveBeenCalledWith(
      expect.objectContaining({
        // the failed attempt's diagnostic reaches the fix agent, not an empty report
        report: { exitCode: 1, timedOut: false, diagnostic: 'boom' },
        verifyCommand: 'npm run test:e2e',
        baseUrl: 'http://127.0.0.1:32123',
        attempt: 1,
        maxFixAttempts: 1,
        label: 'Verify',
      })
    );
    // the container restart + health wait sit between the two verify attempts
    expect(restartNode).toHaveBeenCalledTimes(1);
    expect(awaitNodeHealthy).toHaveBeenCalledWith('node-1', '/', 120_000);
    // 5 execs: rm+failed verify, rm+passing re-verify, the report cat — the
    // stale clear immediately precedes EVERY attempt (T15)
    expect(execInNode).toHaveBeenCalledTimes(5);
    const execCommands = (execInNode as unknown as ReturnType<typeof vi.fn>).mock.calls.map(
      ([args]) => (args as { command: string[] }).command
    );
    expect(execCommands).toEqual([
      ['rm', '-f', VERIFY_OUTPUT_PATH],
      ['sh', '-lc', 'npm run test:e2e'],
      ['rm', '-f', VERIFY_OUTPUT_PATH],
      ['sh', '-lc', 'npm run test:e2e'],
      ['cat', VERIFY_OUTPUT_PATH],
    ]);
    // the durable progress phase cycles through the fix loop's states — the
    // panel's tracker reads the phase directly instead of inferring it from
    // event ordering — and the passing terminal resets it to provisioning
    // (un-armed) so a redeploy of the done node arms a fresh window
    expect(progressMetasOf(support).map(m => m.phase)).toEqual([
      'provisioning',
      'verifying',
      'fixing',
      'health',
      'verifying',
      'provisioning',
    ]);
    expect(outcome.status).toBe('done');
    expect((outcome.output as { passed?: boolean }).passed).toBe(true);
    expect((outcome.output as { report?: Record<string, unknown> }).report).toEqual({ failures: 0, total: 12 });
    expect(destroyNodeSandbox).toHaveBeenCalledWith('node-1', { reason: 'verification finished' });
  });

  it('a budget runs EXACTLY N fix cycles, then fails with "still failing after N fix run(s)"', async () => {
    const { support } = makeSupport();
    const { fixRunner, fix } = makeFixRunner();
    const { sandboxes, execInNode, restartNode, awaitNodeHealthy, destroyNodeSandbox } = makeSandboxes();
    const { worktrees } = makeWorktrees();
    // T15: the stale-report clear (rm) succeeds; every verify attempt fails
    execInNode.mockImplementation(async ({ command }: { command: string[] }) =>
      command[0] === 'rm' ? execResult() : execResult({ exitCode: 1, stderr: 'AssertionError: still broken' })
    );
    const config = { ...baseConfig, max_fix_attempts: 2 };
    const node = makeNode(config, { support, sandboxes, worktrees, fixRunner });

    const outcome = await node.run(ctx, { task: 'T-1' }, config);

    expect(outcome.status).toBe('failed');
    expect((outcome.output as { passed?: boolean }).passed).toBe(false);
    expect(outcome.reply).toContain('verification still failing after 2 fix run(s)');
    expect(outcome.reply).toContain('AssertionError: still broken');
    // exactly N fix cycles: fix runs 1 and 2, restart+health between attempts,
    // 3 verify attempts in total (fail, fail, fail → exhausted)
    expect(fix).toHaveBeenCalledTimes(2);
    expect(restartNode).toHaveBeenCalledTimes(2);
    expect(awaitNodeHealthy).toHaveBeenCalledTimes(2);
    // 6 execs: (T15 rm + verify) × 3 attempts
    expect(execInNode).toHaveBeenCalledTimes(6);
    expect(destroyNodeSandbox).toHaveBeenCalledWith('node-1', { reason: 'verify command failed' });
    // the detail rides the persisted event (banner-visible), not only the reply
    expect(outcome.event).toContain('verification still failing after 2 fix run(s)');
    expect(outcome.event).toContain('AssertionError: still broken');
    // and the final attempt's diagnostic publishes as the report artifact
    const savedCalls = (support.saveArtifact as unknown as ReturnType<typeof vi.fn>).mock.calls as unknown as Parameters<
      NodeSupport['saveArtifact']
    >[];
    const reportArt = savedCalls.find(([, , kind]) => kind === 'verify_report');
    expect(reportArt).toBeDefined();
    expect(String(reportArt?.[3])).toContain('AssertionError: still broken');
  });

  it('a provisioning failure lands its detail in the persisted event, sandbox destroyed', async () => {
    const { support } = makeSupport();
    const { sandboxes, ensureNodeSandbox, destroyNodeSandbox } = makeSandboxes();
    ensureNodeSandbox.mockRejectedValue(new Error('docker daemon unreachable'));
    const { worktrees } = makeWorktrees();
    const node = makeNode(baseConfig, { support, sandboxes, worktrees });

    const outcome = await node.run(ctx, { task: 'T-1' }, baseConfig);

    expect(outcome.status).toBe('failed');
    expect(outcome.event).toContain('docker daemon unreachable');
    expect(destroyNodeSandbox).toHaveBeenCalledWith('node-1', { reason: 'verification failed' });
  });

  it('a corrupt progress blob is discarded loudly and the run arms fresh instead of trapping retries', async () => {
    const { support } = makeSupport({ phase: 'bogus-phase', deadlineAt: 'not-a-number' });
    const { sandboxes, execInNode, ensureNodeSandbox } = makeSandboxes();
    const { worktrees } = makeWorktrees();
    execInNode.mockResolvedValue(execResult({ exitCode: 0 }));
    const node = makeNode(baseConfig, { support, sandboxes, worktrees });

    const outcome = await node.run(ctx, { task: 'T-1' }, baseConfig);

    expect(outcome.status).toBe('done');
    expect(ensureNodeSandbox).toHaveBeenCalled();
    expect(support.emitLifecycle).toHaveBeenCalledWith(
      'flow-1',
      'node-1',
      expect.stringContaining('ignoring unreadable verify progress')
    );
  });

  it('the budget persists in the progress artifact — a resume reads the spent count and never re-spends it', async () => {
    const { support } = makeSupport();
    const { fixRunner, fix } = makeFixRunner();
    const { sandboxes, execInNode } = makeSandboxes();
    const { worktrees } = makeWorktrees();
    // T15: the stale-report clear (rm) succeeds; every verify attempt fails
    execInNode.mockImplementation(async ({ command }: { command: string[] }) =>
      command[0] === 'rm' ? execResult() : execResult({ exitCode: 1, stderr: 'boom' })
    );
    const config = { ...baseConfig, max_fix_attempts: 2 };
    const node = makeNode(config, { support, sandboxes, worktrees, fixRunner });

    const first = await node.run(ctx, { task: 'T-1' }, config);
    expect(first.status).toBe('failed');

    // the spent budget + the loop's final phase are readable from the persisted progress meta
    const progressMetas = progressMetasOf(support);
    expect(progressMetas.length).toBeGreaterThan(0);
    expect(progressMetas[progressMetas.length - 1]?.fixes).toBe(2);
    expect(progressMetas[progressMetas.length - 1]?.phase).toBe('verifying');

    // a resume that loads the last persisted progress starts at fixes=2: the
    // first failed attempt exhausts the budget with NO new fix run
    (support.latestArtifact as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
      id: 'art_prog',
      version: 9,
      content: '',
      meta: progressMetas[progressMetas.length - 1],
    });
    const resumeNode = makeNode(config, { support, sandboxes, worktrees, fixRunner });
    const resumed = await resumeNode.run(ctx, { task: 'T-1' }, config);

    expect(resumed.status).toBe('failed');
    expect(resumed.reply).toContain('verification still failing after 2 fix run(s)');
    expect(fix).toHaveBeenCalledTimes(2); // the resume added none
  });

  it('a RunSupersededError from a fix run ends the loop quietly — the node terminals without throwing', async () => {
    const { support } = makeSupport();
    // T11: this run holds attempt att_old; its successor has since claimed
    // the node (the fix run surfaces the supersede). The run's terminal
    // destroy must be conditioned on att_old — the manager no-ops it
    // against the successor's re-stamped row (manager suite proves the
    // no-op), so the successor's sandbox SURVIVES this run's finally.
    (support.nodeByKey as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
      ...nodeRow,
      attemptId: 'att_old',
    });
    const { fixRunner } = makeFixRunner(new RunSupersededError('node-1', 'cancelled', 'att_old'));
    const { sandboxes, ensureNodeSandbox, execInNode, restartNode, awaitNodeHealthy, destroyNodeSandbox } =
      makeSandboxes();
    const { worktrees } = makeWorktrees();
    // T15: the stale-report clear (rm) succeeds; the verify attempt fails
    execInNode.mockImplementation(async ({ command }: { command: string[] }) =>
      command[0] === 'rm' ? execResult() : execResult({ exitCode: 1, stderr: 'boom' })
    );
    const config = { ...baseConfig, max_fix_attempts: 1 };
    const node = makeNode(config, { support, sandboxes, worktrees, fixRunner });

    // no throw: the loop ends quietly, echoing the node's current state
    const outcome = await node.run(ctx, { task: 'T-1' }, config);

    expect(outcome.status).toBe('cancelled');
    expect(outcome.event).toBe('Verify superseded');
    expect(outcome.reply).toBe('');
    // the loop stopped at the fix step: no restart, no re-verify
    expect(restartNode).not.toHaveBeenCalled();
    expect(awaitNodeHealthy).not.toHaveBeenCalled();
    // T15: rm + the one failed verify attempt, then the fix run superseded
    expect(execInNode).toHaveBeenCalledTimes(2);
    // the sandbox was claimed under this run's attempt, and the terminal
    // destroy is fenced on that same attempt — it cannot destroy the
    // successor's sandbox/progress
    expect(ensureNodeSandbox).toHaveBeenCalledWith(expect.objectContaining({ attemptId: 'att_old' }));
    expect(destroyNodeSandbox).toHaveBeenCalledWith('node-1', {
      reason: 'verification superseded',
      attemptId: 'att_old',
    });
  });

  it('recover() is always manual with the retry reason', async () => {
    const { support } = makeSupport();
    const { sandboxes } = makeSandboxes();
    const { worktrees } = makeWorktrees();
    const node = makeNode(baseConfig, { support, sandboxes, worktrees });

    for (const status of ['running', 'finished', 'error'] as const) {
      const res = await node.recover(ctx, nodeRow, { status } as AgentRunResult, 'server restarted');
      expect(res.kind).toBe('manual');
      expect(res.kind === 'manual' && res.reason).toContain('the verify run did not finish');
      expect(res.kind === 'manual' && res.reason).toContain('the sandbox is adopted or re-created');
    }
  });
});

// ── agent mode (verify-agent-mode plan, Phase 3) ─────────────────────────────

/** An agent-mode verdict with one grounded finding. */
const agentVerdict = (overrides: Partial<VerifyAgentVerdict> = {}): VerifyAgentVerdict => ({
  passed: true,
  summary: 'the checkout flow works end to end',
  findings: [
    {
      severity: 'minor',
      area: 'cart badge',
      description: 'the badge count lags one item behind after a fast double-add',
      evidence: 'sandbox_http POST /cart/add twice → badge showed 1 (observed)',
    },
  ],
  report: {},
  ...overrides,
});

const failingVerdict = agentVerdict({
  passed: false,
  summary: 'checkout fails on empty cart',
  findings: [
    {
      severity: 'blocker',
      area: 'checkout',
      description: 'empty cart submit throws a 500',
      evidence: 'POST /checkout returned 500 (sandbox_http)',
    },
  ],
});

const agentConfig = { verify_mode: 'agent', verify_command: '' };

describe('VerifyNode.run — agent mode', () => {
  it('runs with an empty verify_command when the mode is agent — the guard is mode-aware', async () => {
    const { support } = makeSupport();
    const { sandboxes, execInNode } = makeSandboxes();
    const { worktrees } = makeWorktrees();
    const { agentRunner, verify } = makeAgentVerifier([agentVerdict()]);
    const node = makeNode(agentConfig, { support, sandboxes, worktrees, agentRunner });

    const outcome = await node.run(ctx, { task: 'T-1' }, agentConfig);

    expect(outcome.status).toBe('done');
    expect(verify).toHaveBeenCalledTimes(1);
    expect(execInNode).not.toHaveBeenCalled();
  });

  it('agent success publishes the output envelope, the verdict artifact and the findings reply', async () => {
    const { support } = makeSupport();
    const { sandboxes, destroyNodeSandbox } = makeSandboxes();
    const { worktrees } = makeWorktrees();
    const verdict = agentVerdict();
    const { agentRunner } = makeAgentVerifier([verdict]);
    const node = makeNode(agentConfig, { support, sandboxes, worktrees, agentRunner });

    const outcome = await node.run(ctx, { task: 'T-1' }, agentConfig);

    expect(outcome.status).toBe('done');
    expect(outcome.output).toEqual({
      passed: true,
      sandboxId: 'sbx_1',
      baseUrl: 'http://127.0.0.1:32123',
      report: {},
    });
    expect(outcome.reply).toContain('the checkout flow works end to end');
    expect(outcome.reply).toContain('- [minor] cart badge: the badge count lags one item behind');
    // the report artifact rides the terminal batch: full verdict content, agent meta
    const savedCalls = (support.saveArtifact as unknown as ReturnType<typeof vi.fn>).mock.calls as unknown as Parameters<
      NodeSupport['saveArtifact']
    >[];
    const reportArt = savedCalls.find(([, , kind]) => kind === 'verify_report');
    expect(reportArt).toBeDefined();
    expect(JSON.parse(reportArt?.[3] ?? '')).toEqual(verdict);
    expect(reportArt?.[4]).toEqual({ mode: 'agent', summary: verdict.summary });
    expect(destroyNodeSandbox).toHaveBeenCalledWith('node-1', { reason: 'verification finished' });
  });

  it('a failed agent verdict with no budget is watch mode: done with passed: false, no fix run', async () => {
    const { support } = makeSupport();
    const { fixRunner, fix } = makeFixRunner();
    const { sandboxes } = makeSandboxes();
    const { worktrees } = makeWorktrees();
    const { agentRunner, verify } = makeAgentVerifier([failingVerdict]);
    const node = makeNode(agentConfig, { support, sandboxes, worktrees, fixRunner, agentRunner });

    const outcome = await node.run(ctx, { task: 'T-1' }, agentConfig);

    expect(outcome.status).toBe('done');
    expect((outcome.output as { passed?: boolean }).passed).toBe(false);
    expect(outcome.reply).toContain('Watch mode');
    expect(verify).toHaveBeenCalledTimes(1);
    expect(fix).not.toHaveBeenCalled();
  });

  it('a failed agent verdict spends the budget: 2 fix runs + re-verify cycles, then exhausts with the diagnostic tail', async () => {
    const { support } = makeSupport();
    const { fixRunner, fix } = makeFixRunner();
    const { sandboxes, restartNode, awaitNodeHealthy } = makeSandboxes();
    const { worktrees } = makeWorktrees();
    const { agentRunner, verify } = makeAgentVerifier([failingVerdict]);
    const config = { ...agentConfig, max_fix_attempts: 2 };
    const node = makeNode(config, { support, sandboxes, worktrees, fixRunner, agentRunner });

    const outcome = await node.run(ctx, { task: 'T-1' }, config);

    // 3 verification attempts (fail, fail, fail → exhausted), exactly 2 fix runs
    expect(verify).toHaveBeenCalledTimes(3);
    expect(fix).toHaveBeenCalledTimes(2);
    // each fix call carries the mode + the FULL verdict as its failure context
    const fixCalls = (fix as unknown as ReturnType<typeof vi.fn>).mock.calls as unknown as Array<
      [Record<string, unknown>]
    >;
    expect(fixCalls.length).toBe(2);
    for (const [args] of fixCalls) {
      expect(args).toMatchObject({
        verifyMode: 'agent',
        report: failingVerdict,
        baseUrl: 'http://127.0.0.1:32123',
      });
    }
    // restart + health wait sit between the verification attempts
    expect(restartNode).toHaveBeenCalledTimes(2);
    expect(awaitNodeHealthy).toHaveBeenCalledTimes(2);
    // the exhaustion reply carries the diagnostic tail (summary + findings)
    expect(outcome.status).toBe('failed');
    expect(outcome.reply).toContain('verification still failing after 2 fix run(s)');
    expect(outcome.reply).toContain('checkout fails on empty cart');
    expect(outcome.reply).toContain('- [blocker] checkout: empty cart submit throws a 500');
  });

  it('an agent report violating the declared output_schema is the typed output-contract violation', async () => {
    const { support } = makeSupport();
    const { sandboxes } = makeSandboxes();
    const { worktrees } = makeWorktrees();
    const { agentRunner } = makeAgentVerifier([
      agentVerdict({ report: { failures: 'not-a-number' } }),
    ]);
    const config = {
      ...agentConfig,
      output_schema: { type: 'object', properties: { failures: { type: 'number' } }, required: ['failures'] },
    };
    const node = makeNode(config, { support, sandboxes, worktrees, agentRunner });

    const outcome = await node.run(ctx, { task: 'T-1' }, config);

    expect(outcome.status).toBe('failed');
    expect(outcome.reply).toContain('failures');
    expect(support.emit).toHaveBeenCalledWith(
      'flow-1',
      'node-1',
      'output_contract_violation',
      expect.any(String),
      expect.objectContaining({ nodeKey: 'verify_1', issues: expect.arrayContaining([expect.stringContaining('failures')]) })
    );
  });

  it('a non-empty agent report with NO declared schema is the same typed violation (the mode-invariant rule)', async () => {
    const { support } = makeSupport();
    const { sandboxes } = makeSandboxes();
    const { worktrees } = makeWorktrees();
    const { agentRunner } = makeAgentVerifier([
      agentVerdict({ passed: false, report: { coverage: 0.4 } }),
    ]);
    const node = makeNode(agentConfig, { support, sandboxes, worktrees, agentRunner });

    const outcome = await node.run(ctx, { task: 'T-1' }, agentConfig);

    expect(outcome.status).toBe('failed');
    expect(support.emit).toHaveBeenCalledWith(
      'flow-1',
      'node-1',
      'output_contract_violation',
      expect.stringContaining('the verification agent produced a report but the node declares no output_schema'),
      expect.objectContaining({ nodeKey: 'verify_1' })
    );
  });

  it('an AgentOutputError (no_json) from the runner is the typed event + failed outcome, sandbox destroyed', async () => {
    const { support } = makeSupport();
    const { sandboxes, destroyNodeSandbox } = makeSandboxes();
    const { worktrees } = makeWorktrees();
    const boom = new AgentOutputError({
      code: AGENT_OUTPUT_ERROR.NO_JSON,
      label: 'Verify verification',
      message: 'Verify verification: the agent response contained no JSON. the verification agent must return the verdict JSON (the output contract)',
      issues: [],
      response: 'looks fine to me',
    });
    const { agentRunner } = makeAgentVerifier([boom]);
    const node = makeNode(agentConfig, { support, sandboxes, worktrees, agentRunner });

    const outcome = await node.run(ctx, { task: 'T-1' }, agentConfig);

    expect(outcome.status).toBe('failed');
    expect(outcome.reply).toContain('the agent response contained no JSON');
    expect(support.emit).toHaveBeenCalledWith(
      'flow-1',
      'node-1',
      'output_contract_violation',
      expect.any(String),
      expect.objectContaining({ nodeKey: 'verify_1', code: 'no_json' })
    );
    expect(destroyNodeSandbox).toHaveBeenCalledWith('node-1', {
      reason: 'verification agent failed to produce a verdict',
    });
  });

  it('an AgentReplySignal from the runner fails with the question named, sandbox destroyed', async () => {
    const { support } = makeSupport();
    const { sandboxes, destroyNodeSandbox, execInNode } = makeSandboxes();
    const { worktrees } = makeWorktrees();
    const signal = new AgentReplySignal({
      reply: { message: 'Which environment should I verify against?' },
      response: '{"reply":{"message":"Which environment should I verify against?"}}',
    });
    const { agentRunner } = makeAgentVerifier([signal]);
    const node = makeNode(agentConfig, { support, sandboxes, worktrees, agentRunner });

    const outcome = await node.run(ctx, { task: 'T-1' }, agentConfig);

    expect(outcome.status).toBe('failed');
    expect(outcome.reply).toContain('Which environment should I verify against?');
    expect(support.emitLifecycle).toHaveBeenCalledWith(
      'flow-1',
      'node-1',
      expect.stringContaining('asked a question instead of returning a verdict')
    );
    expect(execInNode).not.toHaveBeenCalled();
    expect(destroyNodeSandbox).toHaveBeenCalledWith('node-1', {
      reason: 'verification agent asked a question',
    });
  });

  it('a deadline that elapsed mid-loop fails fast before the second attempt — the second verify never starts', async () => {
    const { support } = makeSupport();
    const { sandboxes, restartNode } = makeSandboxes();
    const { worktrees } = makeWorktrees();
    const verify = vi.fn(async () => {
      // the first attempt starts in-window and runs long (an in-window attempt is honored)
      await new Promise(resolve => setTimeout(resolve, 250));
      return { verdict: failingVerdict };
    });
    const { fixRunner, fix } = makeFixRunner();
    const config = { ...agentConfig, max_fix_attempts: 2, timeout_ms: 100 };
    const node = makeNode(config, { support, sandboxes, worktrees, fixRunner, agentRunner: { verify } as unknown as VerifyAgentRunner });

    const outcome = await node.run(ctx, { task: 'T-1' }, config);

    expect(outcome.status).toBe('failed');
    expect(outcome.reply).toContain('verify timed out');
    expect(outcome.reply).toContain('Retry the verify node to start a fresh');
    // T15: the timeout TERMINAL reset the durable progress — the promised
    // retry arms a fresh window instead of reloading this elapsed deadline
    const metas = progressMetasOf(support);
    expect(metas[metas.length - 1]).toMatchObject({ phase: 'provisioning', deadlineAt: null, fixes: 0 });
    expect(verify).toHaveBeenCalledTimes(1); // the second attempt never started
    // the in-window attempt was honored — its fix run legitimately happened;
    // the loop then failed fast BEFORE the second verification
    expect(fix).toHaveBeenCalledTimes(1);
    expect(restartNode).toHaveBeenCalledTimes(1);
  });

  it('verify_model and verify_prompt_body reach the runner from the config', async () => {
    const { support } = makeSupport();
    const { sandboxes } = makeSandboxes();
    const { worktrees } = makeWorktrees();
    const { agentRunner, verify } = makeAgentVerifier([agentVerdict()]);
    const config = {
      ...agentConfig,
      verify_model: 'claude-opus-4',
      verify_prompt_body: 'Verify ONLY the login page. Be strict.',
    };
    const node = makeNode(config, { support, sandboxes, worktrees, agentRunner });

    await node.run(ctx, { task: 'T-1' }, config);

    expect(verify).toHaveBeenCalledWith(
      expect.objectContaining({
        model: 'claude-opus-4',
        promptBody: 'Verify ONLY the login page. Be strict.',
        branch: 'feature/T-1-flow1',
        baseUrl: 'http://127.0.0.1:32123',
        label: 'Verify',
      })
    );
  });
});
