import fs from 'fs';
import os from 'os';
import path from 'path';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { workspacePaths } from '../../../git/workspacePaths';
import { WorktreeRemover } from './worktreeRemover';
import { loggerSpies, resetLoggerSpies } from '@/tests/helpers/loggerMock';

vi.mock('@/lib/logging/logger', async () => {
  const { makeLoggerMock } = await import('@/tests/helpers/loggerMock');
  return { logger: makeLoggerMock(), moduleLogger: () => makeLoggerMock() };
});

// ── db + git mocks (hoisted above the static imports) ────────────────────────
// The safety-gate tests below never reach the db (the gate refuses first);
// the journal / convergence tests drive it through these mocks.

const flowFindUnique = vi.hoisted(() => vi.fn());
const flowUpdate = vi.hoisted(() => vi.fn());
const removalCreateMany = vi.hoisted(() => vi.fn());
const removalDeleteMany = vi.hoisted(() => vi.fn());
const repoById = vi.hoisted(() => vi.fn());
const emitEvent = vi.hoisted(() => vi.fn());
const uid = vi.hoisted(() => vi.fn());
const removeWorktree = vi.hoisted(() => vi.fn());

vi.mock('../../../db/app', () => ({
  db: {
    prisma: {
      flow: { findUnique: flowFindUnique, update: flowUpdate },
      worktreeRemoval: { createMany: removalCreateMany, deleteMany: removalDeleteMany },
    },
    repoById,
    emitEvent,
    uid,
  },
}));

// keep the real pure helpers (containsPath / samePath / guards); stub only
// the git-removing entry point the remover calls
vi.mock('../../../git/worktrees/worktrees', async importOriginal => ({
  ...(await importOriginal<object>()),
  worktrees: { removeWorktree },
}));

// A workspace root under the real os.tmpdir, so the containment gate passes.
// Created + CANONICALIZED up front: the gate resolves the spied root through
// realpath (macOS: /var → /private/var) but containsPath() only path.resolves,
// so every test path must share the root's canonical spelling.
const tmpRoot = path.join(os.tmpdir(), 'wt-remover-test-root');
fs.mkdirSync(tmpRoot, { recursive: true });
const testRoot = fs.realpathSync.native(tmpRoot);

afterAll(() => {
  fs.rmSync(tmpRoot, { recursive: true, force: true });
});

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(workspacePaths, 'worktreesRoot').mockReturnValue(testRoot);
});

afterEach(() => {
  vi.restoreAllMocks();
  resetLoggerSpies();
});

describe('WorktreeRemover safety gate', () => {
  it('refuses a removal target outside the workspace dir without touching the db', async () => {
    const remover = new WorktreeRemover();
    const done = await remover.removeWorktreeDir({
      flowId: null,
      repoPath: null,
      wtPath: '/definitely-not-the-devflow-workspace/some-wt',
      branch: null,
    });
    expect(done).toBe(false);
    expect(loggerSpies.warn).toHaveBeenCalledWith(
      expect.objectContaining({ wtPath: '/definitely-not-the-devflow-workspace/some-wt' }),
      'refusing removal outside the workspace dir'
    );
    expect(removalCreateMany).not.toHaveBeenCalled();
  });

  it('refuses a dangerous removal path inside the workspace (the hub itself)', async () => {
    const hub = path.join(testRoot, 'hub');
    const remover = new WorktreeRemover();
    const done = await remover.removeWorktreeDir({
      flowId: 'flow-1',
      repoPath: hub,
      wtPath: hub,
      branch: 'mr/x',
    });
    expect(done).toBe(false);
    expect(loggerSpies.warn).toHaveBeenCalledWith(
      expect.objectContaining({ wtPath: hub }),
      'refusing dangerous removal path'
    );
    expect(removalCreateMany).not.toHaveBeenCalled();
  });
});

describe('WorktreeRemover journalFlowWorktreeRemoval', () => {
  it('returns null without recording when the flow has no worktree', async () => {
    flowFindUnique.mockResolvedValue({
      worktreeDir: null,
      worktreeBranch: null,
      mrBranch: null,
      repoId: null,
    });
    const remover = new WorktreeRemover();
    const target = await remover.journalFlowWorktreeRemoval('flow-1', { reason: 'flow deleted' });
    expect(target).toBeNull();
    expect(removalCreateMany).not.toHaveBeenCalled();
  });

  it('journals the binding as a crash-safe record and returns the runnable target', async () => {
    const wtPath = path.join(testRoot, 'flow-1');
    const hub = path.join(testRoot, 'hub');
    flowFindUnique.mockResolvedValue({
      worktreeDir: wtPath,
      worktreeBranch: 'mr/x',
      mrBranch: 'mr/y',
      repoId: 'repo-1',
    });
    repoById.mockResolvedValue({ localPath: hub });
    uid.mockReturnValue('wtrem_1');

    const remover = new WorktreeRemover();
    const target = await remover.journalFlowWorktreeRemoval('flow-1', { reason: 'flow deleted' });

    expect(removalCreateMany).toHaveBeenCalledWith({
      data: [
        {
          id: 'wtrem_1',
          flowId: 'flow-1',
          repoPath: hub,
          path: wtPath,
          branch: 'mr/x',
          deleteBranch: false,
          reason: 'flow deleted',
          createdAt: expect.any(Date),
        },
      ],
      skipDuplicates: true,
    });
    expect(target).toEqual({
      flowId: 'flow-1',
      repoPath: hub,
      wtPath,
      branch: 'mr/x',
      deleteBranch: false,
      reason: 'flow deleted',
      recordId: 'wtrem_1',
    });
    expect(removeWorktree).not.toHaveBeenCalled(); // journaling runs no git
  });

  it('records nothing when the target fails the safety gate', async () => {
    flowFindUnique.mockResolvedValue({
      worktreeDir: '/elsewhere-not-the-workspace/flow-1',
      worktreeBranch: 'mr/x',
      mrBranch: null,
      repoId: null,
    });
    const remover = new WorktreeRemover();
    const target = await remover.journalFlowWorktreeRemoval('flow-1');
    expect(target).toBeNull();
    expect(removalCreateMany).not.toHaveBeenCalled();
    expect(loggerSpies.warn).toHaveBeenCalledWith(
      expect.objectContaining({ wtPath: '/elsewhere-not-the-workspace/flow-1' }),
      'refusing removal outside the workspace dir'
    );
  });
});

describe('WorktreeRemover removal convergence', () => {
  it('treats an already-gone dir as done when git removal fails (replay after a crash)', async () => {
    const hub = path.join(testRoot, 'hub-a');
    fs.mkdirSync(path.join(hub, '.git'), { recursive: true });
    try {
      removeWorktree.mockRejectedValue(new Error('worktree is no longer registered with git: gone'));
      // the flow row is already deleted — the completion path skips events
      flowFindUnique.mockResolvedValue(null);
      removalDeleteMany.mockResolvedValue({ count: 1 });

      const remover = new WorktreeRemover();
      const done = await remover.removeWorktreeDir({
        flowId: 'flow-1',
        repoPath: hub,
        wtPath: path.join(testRoot, 'gone-wt'), // never created — already gone
        branch: null,
        recordId: 'wtrem_9',
      });

      expect(done).toBe(true);
      expect(removalDeleteMany).toHaveBeenCalledWith({ where: { id: 'wtrem_9' } });
      expect(emitEvent).not.toHaveBeenCalled();
    } finally {
      fs.rmSync(hub, { recursive: true, force: true });
    }
  });

  it('defers (record survives) when git removal fails and the dir remains', async () => {
    const hub = path.join(testRoot, 'hub-b');
    const wtPath = path.join(testRoot, 'still-here-wt');
    fs.mkdirSync(path.join(hub, '.git'), { recursive: true });
    fs.mkdirSync(wtPath, { recursive: true });
    try {
      removeWorktree.mockRejectedValue(new Error('lock held'));
      flowFindUnique.mockResolvedValue(null);

      const remover = new WorktreeRemover();
      const done = await remover.removeWorktreeDir({
        flowId: 'flow-1',
        repoPath: hub,
        wtPath,
        branch: null,
        recordId: 'wtrem_8',
      });

      expect(done).toBe(false);
      expect(removalDeleteMany).not.toHaveBeenCalled(); // the record survives for the sweep
      expect(loggerSpies.warn).toHaveBeenCalledWith(
        expect.objectContaining({ wtPath, err: expect.objectContaining({ message: 'lock held' }) }),
        'removal deferred'
      );
    } finally {
      fs.rmSync(hub, { recursive: true, force: true });
      fs.rmSync(wtPath, { recursive: true, force: true });
    }
  });

  it('plain-deletes an orphaned dir asynchronously when the hub is gone', async () => {
    const wtPath = path.join(testRoot, 'orphan-wt');
    fs.mkdirSync(wtPath, { recursive: true });
    fs.writeFileSync(path.join(wtPath, 'leftover.txt'), 'x');
    flowFindUnique.mockResolvedValue(null);
    removalDeleteMany.mockResolvedValue({ count: 1 });
    try {
      const remover = new WorktreeRemover();
      const done = await remover.removeWorktreeDir({
        flowId: 'flow-1',
        repoPath: null,
        wtPath,
        branch: null,
        recordId: 'wtrem_7',
      });
      expect(done).toBe(true);
      expect(fs.existsSync(wtPath)).toBe(false);
      expect(removalDeleteMany).toHaveBeenCalledWith({ where: { id: 'wtrem_7' } });
    } finally {
      fs.rmSync(wtPath, { recursive: true, force: true });
    }
  });
});
