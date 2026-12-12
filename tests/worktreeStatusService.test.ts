import { beforeEach, describe, expect, it, vi } from 'vitest';

const findMany = vi.hoisted(() => vi.fn());
const repoById = vi.hoisted(() => vi.fn());
const listWorktrees = vi.hoisted(() => vi.fn());
const isWorktreeDirty = vi.hoisted(() => vi.fn());
const localBranchState = vi.hoisted(() => vi.fn());

vi.mock('@/lib/db/app', () => ({
  db: {
    prisma: { flow: { findMany } },
    repoById,
  },
}));

vi.mock('@/lib/git/worktrees/worktrees', () => ({
  worktrees: { listWorktrees, isWorktreeDirty },
}));

vi.mock('@/lib/git/worktrees/utils/worktreePaths', () => ({
  samePath: (left: string, right: string) => left === right,
}));

vi.mock('@/lib/git/local/localGit', () => ({
  localGit: { localBranchState },
}));

import { WorktreeStatusService } from '@/lib/engine/runtime/worktreeStatusService';

const flow = {
  id: 'flow-1',
  worktreeDir: '/worktrees/flow-1',
  worktreeBranch: 'bugfix/task-1',
  mrBranch: null,
  repoId: 'repo-1',
};

describe('WorktreeStatusService', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    findMany.mockResolvedValue([flow]);
    repoById.mockResolvedValue({
      localPath: '/repo',
      defaultBranch: 'main',
    });
    listWorktrees.mockResolvedValue([{ path: flow.worktreeDir, branch: 'refs/heads/bugfix/task-1' }]);
  });

  it('uses the persisted branch for metrics and skips diff generation', async () => {
    isWorktreeDirty.mockResolvedValue(true);
    localBranchState.mockResolvedValue({
      exists: true,
      commitsAhead: 2,
      commitsBehind: 3,
      unpushedAhead: 1,
      pushed: true,
      stat: '',
      raw: '',
    });

    const statuses = await new WorktreeStatusService().statusesForActiveFlows();

    expect(statuses['flow-1']).toMatchObject({
      registered: true,
      branch: 'bugfix/task-1',
      dirty: true,
      ahead: 2,
      behind: 3,
      pushed: true,
    });
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        select: expect.objectContaining({ worktreeBranch: true }),
      })
    );
    expect(localBranchState).toHaveBeenCalledWith('/repo', 'bugfix/task-1', 'main', { includeDiff: false });
  });

  it('reports a repo-list failure without throwing away the other rows', async () => {
    listWorktrees.mockRejectedValue(new Error('git worktree list failed'));

    const statuses = await new WorktreeStatusService().statusesForActiveFlows();

    expect(statuses['flow-1']).toEqual({
      path: flow.worktreeDir,
      registered: false,
      reason: 'git worktree list failed',
    });
  });
});
