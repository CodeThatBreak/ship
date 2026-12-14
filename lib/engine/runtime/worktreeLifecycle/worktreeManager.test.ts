import { beforeEach, describe, expect, it, vi } from 'vitest';
import { loggerSpies, resetLoggerSpies } from '@/tests/helpers/loggerMock';

vi.mock('@/lib/logging/logger', async () => {
  const { makeLoggerMock } = await import('@/tests/helpers/loggerMock');
  return { logger: makeLoggerMock(), moduleLogger: () => makeLoggerMock() };
});

import { EVENT_CODE } from '@/constants/eventCodes';
import { ACTIVITY_GROUP } from '@/constants/events';
import type { FlowCtx } from '../../nodes/shared/runContext/types/flowContext';
import type { WorktreeActivity } from './worktreeActivity';
import type { WorktreeDepSetup } from './worktreeDepSetup';
import type { WorktreeRemover } from './worktreeRemover';
import type { WorktreeSweeper } from './worktreeSweeper';

const updateFlow = vi.hoisted(() => vi.fn(async () => ({})));
const findFlow = vi.hoisted(() => vi.fn(async (): Promise<{ worktreeBranch: string } | null> => null));
const emitEvent = vi.hoisted(() => vi.fn(async () => undefined));
const createWorktree = vi.hoisted(() => vi.fn());
const ensureBranchExists = vi.hoisted(() => vi.fn(async () => undefined));

vi.mock('../../../db/app', () => ({
  db: {
    prisma: { flow: { update: updateFlow, findUnique: findFlow } },
    emitEvent,
  },
}));

vi.mock('../../../git/worktrees/worktrees', () => ({
  worktrees: { createWorktree, ensureBranchExists },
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
  lifecycle: vi.fn(async () => ({ data: undefined, meta: undefined })),
  touchNode: vi.fn(async () => undefined),
} as unknown as WorktreeActivity;
const depSetup = {
  setupFlowWorktreeIfNeeded: vi.fn(async () => null),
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
    resetLoggerSpies();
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

describe('WorktreeManager event codes (Phase 2: docs/plans/event-codes-plan.md)', () => {
  /** A fresh ctx per test — the manager persists worktreeDir/branch onto ctx.flow. */
  const flowCtxWith = (repo: Record<string, unknown>) =>
    ({
      flow: { id: 'flow-1', executionMode: 'local', worktreeDir: null, worktreeBranch: null },
      repo: { localPath: '/repo', defaultBranch: 'main', ...repo },
    }) as unknown as FlowCtx;

  beforeEach(() => {
    vi.clearAllMocks();
    // a passthrough lifecycle: data mirrors the caller's extra, meta carries
    // the group — the real wrapper's shape, minus the node lookup
    activity.lifecycle = vi.fn(async (_flowId: string, _nodeId: string | null, extra?: Record<string, unknown>) => ({
      data: extra,
      meta: { activityGroup: ACTIVITY_GROUP.WORKTREE },
    }));
  });

  it('the ready emit carries code worktree.ready and stamps the reused polarity into data', async () => {
    createWorktree.mockResolvedValue({
      dir: '/worktrees/flow-1',
      branch: 'bugfix/requested',
      headBranch: 'bugfix/actual',
      base: 'main',
      reused: false,
    });
    const mgr = new WorktreeManager(activity, depSetup, remover, sweeper);

    await mgr.ensureFlowWorktree(flowCtxWith({ useWorktrees: true }), 'bugfix/requested');

    expect(emitEvent).toHaveBeenCalledWith(
      'flow-1',
      null,
      'lifecycle',
      expect.stringMatching(/^worktree created at \/worktrees\/flow-1/),
      expect.objectContaining({ worktree: '/worktrees/flow-1', branch: 'bugfix/requested', reused: false }),
      undefined,
      { code: EVENT_CODE.WORKTREE_READY, activityGroup: ACTIVITY_GROUP.WORKTREE }
    );
  });

  it('the reused path stamps reused: true under the same worktree.ready code', async () => {
    createWorktree.mockResolvedValue({
      dir: '/worktrees/flow-1',
      branch: 'bugfix/requested',
      headBranch: 'bugfix/actual',
      base: null,
      reused: true,
    });
    const mgr = new WorktreeManager(activity, depSetup, remover, sweeper);

    await mgr.ensureFlowWorktree(flowCtxWith({ useWorktrees: true }), 'bugfix/requested');

    expect(emitEvent).toHaveBeenCalledWith(
      'flow-1',
      null,
      'lifecycle',
      expect.stringMatching(/^worktree reused at \/worktrees\/flow-1/),
      expect.objectContaining({ reused: true }),
      undefined,
      { code: EVENT_CODE.WORKTREE_READY, activityGroup: ACTIVITY_GROUP.WORKTREE }
    );
  });

  it('the registered-checkout emit carries code worktree.checkout and stamps the resolved dir into data', async () => {
    const mgr = new WorktreeManager(activity, depSetup, remover, sweeper);

    await mgr.ensureFlowWorktree(flowCtxWith({ useWorktrees: false }), 'bugfix/requested');

    expect(emitEvent).toHaveBeenCalledWith(
      'flow-1',
      null,
      'lifecycle',
      expect.stringMatching(/^running in the registered checkout/),
      expect.objectContaining({ branch: 'bugfix/requested', dir: '/repo' }),
      undefined,
      { code: EVENT_CODE.WORKTREE_CHECKOUT, activityGroup: ACTIVITY_GROUP.WORKTREE }
    );
  });

  it('the registered checkout has the flow branch created for it — nothing else can', async () => {
    const mgr = new WorktreeManager(activity, depSetup, remover, sweeper);

    await mgr.ensureFlowWorktree(flowCtxWith({ useWorktrees: false }), 'bugfix/requested');

    // no `worktree add` on this path: without the explicit ensure the branch
    // exists nowhere and the run's own checkout has nothing to start from
    expect(ensureBranchExists).toHaveBeenCalledWith('/repo', 'bugfix/requested', 'main');
  });
});

describe('WorktreeManager ensure mutex (coalescing across every caller)', () => {
  /** A fresh ctx per test — the manager persists worktreeDir/branch onto ctx.flow. */
  const flowCtxWith = (repo: Record<string, unknown> = { useWorktrees: true }) =>
    ({
      flow: { id: 'flow-1', executionMode: 'local', worktreeDir: null, worktreeBranch: null },
      repo: { localPath: '/repo', defaultBranch: 'main', ...repo },
    }) as unknown as FlowCtx;

  beforeEach(() => {
    vi.clearAllMocks();
    findFlow.mockResolvedValue({ worktreeBranch: 'bugfix/requested' });
  });

  it('a second caller joins the in-flight ensure — one createWorktree, one event set', async () => {
    // a controllable first create: hangs until the test releases it
    let release!: (result: {
      dir: string;
      branch: string;
      headBranch: string;
      base: string;
      reused: boolean;
    }) => void;
    createWorktree.mockImplementationOnce(
      () =>
        new Promise(resolve => {
          release = resolve;
        })
    );
    createWorktree.mockResolvedValue({
      dir: '/worktrees/flow-1',
      branch: 'bugfix/requested',
      headBranch: 'bugfix/requested',
      base: 'main',
      reused: false,
    });

    const mgr = new WorktreeManager(activity, depSetup, remover, sweeper);
    const ctx = flowCtxWith();
    const first = mgr.ensureFlowWorktree(ctx, 'bugfix/requested', { nodeId: 'node-1' });
    await new Promise(resolve => setImmediate(resolve));
    expect(createWorktree).toHaveBeenCalledTimes(1); // the first ensure claimed the work

    const second = mgr.ensureFlowWorktree(ctx, 'bugfix/requested', { nodeId: 'node-2' });
    await new Promise(resolve => setImmediate(resolve));
    expect(createWorktree).toHaveBeenCalledTimes(1); // joined, never raced

    release({ dir: '/worktrees/flow-1', branch: 'bugfix/requested', headBranch: 'bugfix/requested', base: 'main', reused: false });
    const [a, b] = await Promise.all([first, second]);
    expect(a.dir).toBe('/worktrees/flow-1');
    expect(b.dir).toBe('/worktrees/flow-1');
    const starts = (emitEvent.mock.calls as unknown as Array<
      [string, string, string, string, unknown, unknown, { code?: string }]
    >).filter(call => call[6]?.code === EVENT_CODE.WORKTREE_SETUP_STARTED);
    expect(starts).toHaveLength(1); // one ensure, one event set — no duplicate feed rows
  });

  it('a waiter whose branch differs from the shared ensure\u2019s outcome runs its own ensure', async () => {
    let release!: (result: {
      dir: string;
      branch: string;
      headBranch: string;
      base: string;
      reused: boolean;
    }) => void;
    createWorktree.mockImplementationOnce(
      () =>
        new Promise(resolve => {
          release = resolve;
        })
    );
    createWorktree.mockResolvedValue({
      dir: '/worktrees/flow-1',
      branch: 'other/branch',
      headBranch: 'other/branch',
      base: null,
      reused: true,
    });

    const mgr = new WorktreeManager(activity, depSetup, remover, sweeper);
    const ctx = flowCtxWith();
    const first = mgr.ensureFlowWorktree(ctx, 'bugfix/requested', { nodeId: 'node-1' });
    await new Promise(resolve => setImmediate(resolve));

    // the shared ensure persists bugfix/requested; this caller wants another
    // branch — the durable-row check refuses the shared binding and the
    // waiter runs its own ensure for its branch
    const second = mgr.ensureFlowWorktree(ctx, 'other/branch', { nodeId: 'node-2' });
    release({ dir: '/worktrees/flow-1', branch: 'bugfix/requested', headBranch: 'bugfix/requested', base: 'main', reused: false });
    await first;
    const b = await second;

    expect(createWorktree).toHaveBeenCalledTimes(2);
    expect(createWorktree.mock.calls[1][0]).toMatchObject({ branch: 'other/branch' });
    expect(b.dir).toBe('/worktrees/flow-1');
  });

  it('a shared ensure that FAILED is not adopted — the waiter runs its own (loud) ensure', async () => {
    let reject!: (e: Error) => void;
    createWorktree.mockImplementationOnce(
      () =>
        new Promise((_, rejectFn) => {
          reject = rejectFn;
        })
    );
    createWorktree.mockResolvedValue({
      dir: '/worktrees/flow-1',
      branch: 'bugfix/requested',
      headBranch: 'bugfix/requested',
      base: 'main',
      reused: false,
    });
    findFlow.mockResolvedValue({ worktreeBranch: 'bugfix/requested' });

    const mgr = new WorktreeManager(activity, depSetup, remover, sweeper);
    const ctx = flowCtxWith();
    const first = mgr.ensureFlowWorktree(ctx, 'bugfix/requested', { nodeId: 'node-1' }).catch((e: Error) => e);
    await new Promise(resolve => setImmediate(resolve));

    const second = mgr.ensureFlowWorktree(ctx, 'bugfix/requested', { nodeId: 'node-2' });
    await new Promise(resolve => setImmediate(resolve));
    expect(createWorktree).toHaveBeenCalledTimes(1); // the waiter joined the shared ensure

    // the shared ensure fails loudly — the waiter runs its own instead of
    // adopting the failure
    reject(new Error('git boom'));
    const [firstOutcome, secondOutcome] = await Promise.all([first, second]);
    expect(createWorktree).toHaveBeenCalledTimes(2);
    expect(String(firstOutcome)).toContain('worktree setup failed');
    expect(secondOutcome).toEqual({ dir: '/worktrees/flow-1', setupNote: null });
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
    resetLoggerSpies();
    const removeWorktreeDir = vi.fn(async () => {
      throw new Error('boom');
    });
    const mgr = new WorktreeManager(activity, depSetup, { removeWorktreeDir } as unknown as WorktreeRemover, sweeper);
    mgr.runJournaledRemovals([
      { flowId: 'flow-1', repoPath: null, wtPath: '/worktrees/flow-1', branch: null, recordId: 'wtrem_1' },
    ]);
    await new Promise(resolve => setImmediate(resolve));
    expect(loggerSpies.warn).toHaveBeenCalledWith(
      expect.objectContaining({ wtPath: '/worktrees/flow-1', err: expect.objectContaining({ message: 'boom' }) }),
      'deferred removal failed'
    );
  });
});
