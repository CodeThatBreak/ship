import { describe, expect, it, vi } from 'vitest';
import type { NodeRow } from '../../../../db/rows';
import type { FlowCtx } from '../../shared/runContext/types/flowContext';
import type { NodeSupport } from '../../shared/nodeSupport';
import type { FlowContextHelper } from '../../shared/runContext/flowContextHelper';
import { VerifyPreviewRunner } from './verifyPreviewRunner';
import type { VerifyDef } from '../../schemas/declarativeSchemas';

const ctx = { flow: { id: 'flow-1', mrBranch: null } } as unknown as FlowCtx;
const node = { id: 'node-1', nodeKey: 'verify_1', input: {} } as unknown as NodeRow;
const cfg = {
  image: 'node:22',
  app_port: 3000,
  run_command: 'npm run dev',
  install_command: '',
  verify_command: 'npm run test:e2e',
  verify_mode: 'command',
  health_path: '/',
  health_timeout_ms: 120_000,
  timeout_ms: 600_000,
  max_fix_attempts: 0,
  env: [],
} as unknown as VerifyDef;

/** A fake SandboxManager surface — records the preview-relevant calls. */
const makeSandboxes = () => {
  const ensureNodeSandbox = vi.fn().mockResolvedValue({
    sandboxId: 'sbx_1',
    containerName: 'devflow-sbx-1',
    baseUrl: 'http://127.0.0.1:32123',
    reused: false,
  });
  const destroyNodeSandbox = vi.fn().mockResolvedValue(undefined);
  return { ensureNodeSandbox, destroyNodeSandbox };
};

const WORKTREE_DIR_FIXTURE = '/worktrees/flow-1';

/** Minimal NodeSupport fake — records lifecycle emissions only. */
const makeFakeSupport = () => {
  const emitLifecycle = vi.fn().mockResolvedValue(undefined);
  const support = { emitLifecycle, latestArtifact: vi.fn(), saveArtifact: vi.fn() } as unknown as NodeSupport;
  return { support, emitLifecycle };
};

/** A fake WorktreeManager — resolves the fixture dir (or null = cloud). */
const makeFakeWorktrees = (dir: string | null = WORKTREE_DIR_FIXTURE) => ({
  ensureFlowWorktree: vi.fn().mockResolvedValue({ dir, setupNote: null }),
});

const makeRunner = (parts: {
  support: NodeSupport;
  worktrees: { ensureFlowWorktree: ReturnType<typeof vi.fn> };
  sandboxes: ReturnType<typeof makeSandboxes>;
}) =>
  new VerifyPreviewRunner(
    parts.support,
    { buildBranch: vi.fn().mockReturnValue('feature/T-1-flow1') } as unknown as FlowContextHelper,
    parts.worktrees as never,
    parts.sandboxes as never
  );

describe('VerifyPreviewRunner.preview', () => {
  it('brings the sandbox up from the worktree + spec and destroys nothing', async () => {
    const { support, emitLifecycle } = makeFakeSupport();
    const worktrees = makeFakeWorktrees();
    const sandboxes = makeSandboxes();
    const runner = makeRunner({ support, worktrees, sandboxes });

    const handled = await runner.preview({ ctx, node, cfg, label: 'Verify' });

    expect(handled).toBe(true);
    expect(worktrees.ensureFlowWorktree).toHaveBeenCalledWith(ctx, 'feature/T-1-flow1', { nodeId: 'node-1' });
    expect(sandboxes.ensureNodeSandbox).toHaveBeenCalledWith(
      expect.objectContaining({
        nodeId: 'node-1',
        healthPath: '/',
        healthTimeoutMs: 120_000,
        spec: expect.objectContaining({ image: 'node:22', worktreeDir: WORKTREE_DIR_FIXTURE, containerPort: 3000 }),
      })
    );
    // preview NEVER tears down and never publishes an outcome — the
    // verification record (status/output/verdict) stays untouched
    expect(sandboxes.destroyNodeSandbox).not.toHaveBeenCalled();
    expect(emitLifecycle).not.toHaveBeenCalled();
  });

  it('reports cloud mode as a lifecycle event and provisions nothing', async () => {
    const { support, emitLifecycle } = makeFakeSupport();
    const worktrees = makeFakeWorktrees(null);
    const sandboxes = makeSandboxes();
    const runner = makeRunner({ support, worktrees, sandboxes });

    const handled = await runner.preview({ ctx, node, cfg, label: 'Verify' });

    expect(handled).toBe(true);
    expect(sandboxes.ensureNodeSandbox).not.toHaveBeenCalled();
    expect(emitLifecycle).toHaveBeenCalledWith(
      'flow-1',
      'node-1',
      expect.stringContaining('preview unavailable — verification sandboxes are local-mode only'),
      undefined,
      undefined,
      expect.objectContaining({ code: 'verify.preview_failed' })
    );
  });

  it('a provisioning failure is a lifecycle event, never a throw (the detached door must not strand silently)', async () => {
    const { support, emitLifecycle } = makeFakeSupport();
    const worktrees = makeFakeWorktrees();
    const sandboxes = makeSandboxes();
    sandboxes.ensureNodeSandbox.mockRejectedValue(new Error('docker daemon unreachable'));
    const runner = makeRunner({ support, worktrees, sandboxes });

    await expect(runner.preview({ ctx, node, cfg, label: 'Verify' })).resolves.toBe(true);
    expect(emitLifecycle).toHaveBeenCalledWith(
      'flow-1',
      'node-1',
      expect.stringContaining('preview deploy failed — docker daemon unreachable'),
      undefined,
      undefined,
      expect.objectContaining({ code: 'verify.preview_failed' })
    );
  });

  it('stop tears the preview sandbox down with the user reason', async () => {
    const { support } = makeFakeSupport();
    const sandboxes = makeSandboxes();
    const runner = makeRunner({ support, worktrees: makeFakeWorktrees(), sandboxes });

    await runner.stop('node-1');

    expect(sandboxes.destroyNodeSandbox).toHaveBeenCalledWith('node-1', {
      reason: 'preview torn down by user',
      previewOnly: true,
    });
  });
});
