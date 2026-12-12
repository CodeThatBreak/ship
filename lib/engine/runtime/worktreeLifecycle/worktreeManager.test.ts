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

vi.mock('../../../git/worktrees/worktrees', () => ({
  worktrees: { createWorktree },
}));

vi.mock('../../../git/worktrees/utils/worktreePaths', () => ({
  samePath: (left: string, right: string) => left === right,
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

    expect(updateFlow).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ worktreeBranch: 'bugfix/actual' }),
      })
    );
  });
});

describe('WorktreeManager journaling + detached removal (flow deletion)', () => {
  it('journalFlowWorktreeRemoval delegates to the remover', async () => {
    const journalFlowWorktreeRemoval = vi.fn(async () => null);
    const mgr = new WorktreeManager(
      activity,
      depSetup,
      { journalFlowWorktreeRemoval } as unknown as WorktreeRemover,
      sweeper
    );

    await mgr.journalFlowWorktreeRemoval('flow-1', { reason: 'flow deleted' });

    expect(journalFlowWorktreeRemoval).toHaveBeenCalledWith('flow-1', { reason: 'flow deleted' });
  });

  it('runJournaledRemovals starts each target and returns void — the caller never waits', async () => {
    const removeWorktreeDir = vi.fn(async () => true);
    const mgr = new WorktreeManager(activity, depSetup, { removeWorktreeDir } as unknown as WorktreeRemover, sweeper);
    const target = {
      flowId: 'flow-1',
      repoPath: null,
      wtPath: '/worktrees/flow-1',
      branch: null,
      recordId: 'wtrem_1',
    };

    const returned = mgr.runJournaledRemovals([target]);

    expect(returned).toBeUndefined(); // fire-and-forget: nothing to await
    expect(removeWorktreeDir).toHaveBeenCalledWith(target); // started immediately

    await new Promise(resolve => setImmediate(resolve));
    expect(removeWorktreeDir).toHaveBeenCalledTimes(1); // exactly once, still detached
  });

  it('runJournaledRemovals swallows a rejected removal (the record stays for the sweep)', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const removeWorktreeDir = vi.fn(async () => {
      throw new Error('boom');
    });
    const mgr = new WorktreeManager(activity, depSetup, { removeWorktreeDir } as unknown as WorktreeRemover, sweeper);
    try {
      mgr.runJournaledRemovals([
        { flowId: 'flow-1', repoPath: null, wtPath: '/worktrees/flow-1', branch: null, recordId: 'wtrem_1' },
      ]);
      await new Promise(resolve => setImmediate(resolve));
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('deferred removal of /worktrees/flow-1 failed: boom'));
    } finally {
      warn.mockRestore();
    }
  });
});
