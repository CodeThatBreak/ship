import { describe, expect, it, vi } from 'vitest';
import type { AgentRunResult } from '../../../ports/agentPort';
import type { FlowCtx } from '../../shared/nodeSharedExports';
import type { FlowContextHelper } from '../../shared/runContext/flowContextHelper';
import type { NodeSupport } from '../../shared/nodeSupport';
import type { SandboxManager } from '../../../runtime/sandboxes/sandboxManager';
import type { WorktreeManager } from '../../../runtime/worktreeLifecycle/worktreeManager';
import type { ExecResult } from '../../../runtime/sandboxes/types/sandboxTypes';
import type { NodeRow } from '../../../../db/rows';
import type { VerifyFixRunner } from './verifyFixRunner';
import { RunSupersededError } from '../../../errors/runSupersededError';
import { VERIFY_OUTPUT_PATH } from './constants/verifyVocabulary';

// registry first — it pulls the node kinds (and the prompt assemblies the fix
// runner reaches through the node) in ahead of everything else; the direct
// kind import then hits a live module (resolveNode.test.ts's pattern)
await import('../../registry');
const { VerifyNode } = await import('./verifyNode');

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

const makeNode = (
  config: Record<string, unknown>,
  parts: {
    support: NodeSupport;
    sandboxes: SandboxManager;
    worktrees: WorktreeManager;
    fixRunner?: VerifyFixRunner;
  }
) =>
  new VerifyNode({ id: 'nt_verify_1', name: 'Verify', description: null, config }, 'verify_1', {
    support: parts.support,
    ctxHelper,
    sandboxManager: parts.sandboxes,
    worktreeManager: parts.worktrees,
    verifyFixRunner: parts.fixRunner,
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
      // the spec built from the config + worktree (defaults from VerifyDefSchema)
      expect(ensureNodeSandbox).toHaveBeenCalledWith({
        ctx,
        nodeId: 'node-1',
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
      // the verify command ran with the input + output paths riding the exec env
      expect(execInNode).toHaveBeenNthCalledWith(1, {
        nodeId: 'node-1',
        command: ['sh', '-lc', 'npm run test:e2e'],
        opts: {
          env: { DEVFLOW_INPUT: JSON.stringify(input), DEVFLOW_OUTPUT: VERIFY_OUTPUT_PATH },
          timeoutMs: expect.any(Number),
        },
      });
      expect(execInNode).toHaveBeenNthCalledWith(2, { nodeId: 'node-1', command: ['cat', VERIFY_OUTPUT_PATH] });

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
    execInNode.mockResolvedValueOnce(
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
    execInNode.mockResolvedValueOnce(execResult({ exitCode: 137, timedOut: true, durationMs: 30_000 }));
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

  it('fails with "timed out" WITHOUT provisioning when the durable deadline already elapsed on resume', async () => {
    const { support } = makeSupport({ phase: 'verifying', deadlineAt: Date.now() - 5_000, lastEvent: null });
    const { sandboxes, ensureNodeSandbox, destroyNodeSandbox } = makeSandboxes();
    const { worktrees } = makeWorktrees();
    const node = makeNode(baseConfig, { support, sandboxes, worktrees });

    const outcome = await node.run(ctx, { task: 'T-1' }, baseConfig);

    expect(outcome.status).toBe('failed');
    expect(outcome.reply).toContain('verify timed out');
    expect(ensureNodeSandbox).not.toHaveBeenCalled();
    expect(destroyNodeSandbox).not.toHaveBeenCalled();
  });

  it('a fix cycle restarts the container and re-runs health + verify between attempts', async () => {
    const { support } = makeSupport();
    const { fixRunner, fix } = makeFixRunner();
    const { sandboxes, execInNode, restartNode, awaitNodeHealthy, destroyNodeSandbox } = makeSandboxes();
    const { worktrees } = makeWorktrees();
    // attempt 1 fails → fix → restart/health → attempt 2 passes
    execInNode
      .mockResolvedValueOnce(execResult({ exitCode: 1, stderr: 'boom' })) // attempt 1's verify — fails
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
        report: {},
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
    // 3 execs: the failed verify, the passing re-verify, the report cat
    expect(execInNode).toHaveBeenCalledTimes(3);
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
    execInNode.mockResolvedValue(execResult({ exitCode: 1, stderr: 'AssertionError: still broken' }));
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
    expect(execInNode).toHaveBeenCalledTimes(3);
    expect(destroyNodeSandbox).toHaveBeenCalledWith('node-1', { reason: 'verify command failed' });
  });

  it('the budget persists in the progress artifact — a resume reads the spent count and never re-spends it', async () => {
    const { support } = makeSupport();
    const { fixRunner, fix } = makeFixRunner();
    const { sandboxes, execInNode } = makeSandboxes();
    const { worktrees } = makeWorktrees();
    execInNode.mockResolvedValue(execResult({ exitCode: 1, stderr: 'boom' }));
    const config = { ...baseConfig, max_fix_attempts: 2 };
    const node = makeNode(config, { support, sandboxes, worktrees, fixRunner });

    const first = await node.run(ctx, { task: 'T-1' }, config);
    expect(first.status).toBe('failed');

    // the spent budget is readable from the persisted progress meta
    const progressMetas = ((support.saveArtifact as unknown as ReturnType<typeof vi.fn>).mock.calls as unknown as Parameters<
      NodeSupport['saveArtifact']
    >[])
      .filter(([, , kind]) => kind === 'verify_progress')
      .map(([, , , , meta]) => meta as { fixes?: number | null });
    expect(progressMetas.length).toBeGreaterThan(0);
    expect(progressMetas[progressMetas.length - 1]?.fixes).toBe(2);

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
    const { fixRunner } = makeFixRunner(new RunSupersededError('node-1', 'cancelled', 'run-9'));
    const { sandboxes, execInNode, restartNode, awaitNodeHealthy, destroyNodeSandbox } = makeSandboxes();
    const { worktrees } = makeWorktrees();
    execInNode.mockResolvedValue(execResult({ exitCode: 1, stderr: 'boom' }));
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
    expect(execInNode).toHaveBeenCalledTimes(1);
    expect(destroyNodeSandbox).toHaveBeenCalledWith('node-1', { reason: 'verification superseded' });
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
