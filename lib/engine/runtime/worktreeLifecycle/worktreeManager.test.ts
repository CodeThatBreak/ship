import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { FlowCtx } from '../../nodes/shared/runContext/types/flowContext';
import type { WorktreeActivity } from './worktreeActivity';
import type { WorktreeDepSetup } from './worktreeDepSetup';
import type { WorktreeRemover } from './worktreeRemover';
import type { WorktreeSweeper } from './worktreeSweeper';

const updateFlow = vi.hoisted(() => vi.fn(async () => ({})));
const emitEvent = vi.hoisted(() => vi.fn(async () => undefined));
const createWorktree = vi.hoisted(() => vi.fn());

vi.mock('../../../db/app', () => ({
  db: {
    prisma: { flow: { update: updateFlow } },
    emitEvent,
  },
}));

vi.mock('../../../git/worktrees', () => ({
  samePath: (left: string, right: string) => left === right,
  worktrees: { createWorktree },
}));

vi.mock('../../../git/workspacePaths', () => ({
  workspacePaths: { worktreeDir: (flowId: string) => `/worktrees/${flowId}` },
}));

import { WorktreeManager } from './worktreeManager';

const ctx = {} as FlowCtx; // the pin-win / plan-mode paths never touch the ctx

const activity = {
  lifecycleData: vi.fn(async () => undefined),
  touchNode: vi.fn(async () => undefined),
} as unknown as WorktreeActivity;
const depSetup = {
  setupFlowWorktree: vi.fn(async () => null),
} as unknown as WorktreeDepSetup;
const remover = {} as WorktreeRemover;
const sweeper = {} as WorktreeSweeper;

describe('WorktreeManager.ensureForRun (Option B contract)', () => {
  it('an explicit pin always wins — returned untouched, no manager involvement', async () => {
    const mgr = new WorktreeManager();
    const result = await mgr.ensureForRun(ctx, {
      mode: 'agent',
      cwd: '/explicit/pin',
      defaultBranch: 'build/whatever',
    });
    expect(result).toEqual({ cwd: '/explicit/pin', setupNote: null });
  });

  it('read-only runs (mode=plan) get no worktree', async () => {
    const mgr = new WorktreeManager();
    const result = await mgr.ensureForRun(ctx, { mode: 'plan', defaultBranch: 'build/whatever' });
    expect(result).toEqual({ cwd: undefined, setupNote: null });
  });
});

describe('WorktreeManager worktree branch persistence', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    createWorktree.mockResolvedValue({
      dir: '/worktrees/flow-1',
      branch: 'bugfix/requested',
      headBranch: 'bugfix/actual',
      base: 'main',
      reused: false,
    });
  });

  it('persists the actual checked-out branch with the canonical worktree dir', async () => {
    const flowCtx = {
      flow: {
        id: 'flow-1',
        executionMode: 'local',
        worktreeDir: null,
        worktreeBranch: null,
      },
      repo: { localPath: '/repo', defaultBranch: 'main', useWorktrees: true },
    } as unknown as FlowCtx;
    const mgr = new WorktreeManager(activity, depSetup, remover, sweeper);

    await mgr.ensureFlowWorktree(flowCtx, 'bugfix/requested');

    expect(updateFlow).toHaveBeenCalledWith({
      where: { id: 'flow-1' },
      data: {
        worktreeDir: '/worktrees/flow-1',
        worktreeBranch: 'bugfix/actual',
        updatedAt: expect.any(Date),
      },
    });
    expect(flowCtx.flow.worktreeBranch).toBe('bugfix/actual');
  });

  it('updates the branch even when a reused worktree keeps the same dir', async () => {
    createWorktree.mockResolvedValue({
      dir: '/worktrees/flow-1',
      branch: 'bugfix/requested',
      headBranch: 'bugfix/actual',
      base: null,
      reused: true,
    });
    const flowCtx = {
      flow: {
        id: 'flow-1',
        executionMode: 'local',
        worktreeDir: '/worktrees/flow-1',
        worktreeBranch: 'bugfix/old',
      },
      repo: { localPath: '/repo', defaultBranch: 'main', useWorktrees: true },
    } as unknown as FlowCtx;
    const mgr = new WorktreeManager(activity, depSetup, remover, sweeper);

    await mgr.ensureFlowWorktree(flowCtx, 'bugfix/requested');

    expect(updateFlow).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ worktreeBranch: 'bugfix/actual' }),
    }));
  });
});
