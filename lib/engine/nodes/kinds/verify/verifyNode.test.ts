import { describe, expect, it, vi } from 'vitest';
import type { AgentRunResult } from '../../../ports/agentPort';
import type { FlowCtx } from '../../shared/nodeSharedExports';
import type { FlowContextHelper } from '../../shared/runContext/flowContextHelper';
import type { NodeSupport } from '../../shared/nodeSupport';
import type { SandboxManager } from '../../../runtime/sandboxes/sandboxManager';
import type { WorktreeManager } from '../../../runtime/worktreeLifecycle/worktreeManager';
import type { ExecResult } from '../../../runtime/sandboxes/types/sandboxTypes';
import type { NodeRow } from '../../../../db/rows';
import { VerifyNode } from './verifyNode';
import { VERIFY_OUTPUT_PATH } from './constants/verifyVocabulary';

// ── harness (the gateFixRunner.test.ts style: constructor-injected fakes) ────
// The node's seams are its constructor services — a fake NodeSupport, a fake
// SandboxManager and a fake WorktreeManager flow through the same DI surface
// the pinned singletons occupy in production.

const ctx = { flow: { id: 'flow-1', mrBranch: null } } as unknown as FlowCtx;
const ctxHelper = { buildBranch: vi.fn().mockReturnValue('feature/T-1-flow1') } as unknown as FlowContextHelper;
const nodeRow = { id: 'node-1', nodeKey: 'verify_1', attemptId: null } as unknown as NodeRow;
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

const makeNode = (
  config: Record<string, unknown>,
  parts: {
    support: NodeSupport;
    sandboxes: SandboxManager;
    worktrees: WorktreeManager;
  }
) =>
  new VerifyNode({ id: 'nt_verify_1', name: 'Verify', description: null, config }, 'verify_1', {
    support: parts.support,
    ctxHelper,
    sandboxManager: parts.sandboxes,
    worktreeManager: parts.worktrees,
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

  it('fails with passed: false and the stderr head when the verify command exits non-zero (sandbox still destroyed)', async () => {
    const { support } = makeSupport();
    const { sandboxes, execInNode, destroyNodeSandbox } = makeSandboxes();
    const { worktrees } = makeWorktrees();
    execInNode
      .mockResolvedValueOnce(
        execResult({
          exitCode: 1,
          stderr: 'AssertionError: expected 5 to be 3\n    at Test.fn (test.js:2:3)\n',
        })
      )
      .mockResolvedValueOnce(execResult()); // the report cat
    const node = makeNode(baseConfig, { support, sandboxes, worktrees });

    const outcome = await node.run(ctx, { task: 'T-1' }, baseConfig);

    expect(outcome.status).toBe('failed');
    expect((outcome.output as { passed?: boolean }).passed).toBe(false);
    expect(outcome.reply).toContain('exited with code 1');
    expect(outcome.reply).toContain('AssertionError: expected 5 to be 3');
    expect(destroyNodeSandbox).toHaveBeenCalledWith('node-1', { reason: 'verify command failed' });
  });

  it('fails when the verify command times out (sandbox still destroyed)', async () => {
    const { support } = makeSupport();
    const { sandboxes, execInNode, destroyNodeSandbox } = makeSandboxes();
    const { worktrees } = makeWorktrees();
    execInNode
      .mockResolvedValueOnce(execResult({ exitCode: 137, timedOut: true, durationMs: 30_000 }))
      .mockResolvedValueOnce(execResult()); // the report cat
    const node = makeNode(baseConfig, { support, sandboxes, worktrees });

    const outcome = await node.run(ctx, { task: 'T-1' }, baseConfig);

    expect(outcome.status).toBe('failed');
    expect(outcome.reply).toContain('exceeded the timeout and was killed');
    expect(destroyNodeSandbox).toHaveBeenCalledWith('node-1', { reason: 'verify command timed out' });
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
