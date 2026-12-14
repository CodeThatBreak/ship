import { beforeEach, describe, expect, it, vi } from 'vitest';
import { EVENT_CODE } from '@/constants/eventCodes';
import type { Repo } from '../../../db/app';
import type { FlowCtx } from '../../nodes/shared/runContext/types/flowContext';
import { WorktreeActivity } from './worktreeActivity';
import { WorktreeDepSetup } from './worktreeDepSetup';

const eventFindFirst = vi.hoisted(() => vi.fn(async (): Promise<{ code: string } | null> => null));
const emitEvent = vi.hoisted(() => vi.fn(async () => undefined));
const setupRun = vi.hoisted(() => vi.fn());

vi.mock('../../../db/app', () => ({
  db: {
    prisma: { event: { findFirst: eventFindFirst } },
    emitEvent,
  },
}));

vi.mock('../../../git/worktrees/setup/worktreeSetup', () => ({
  worktreeSetup: {
    run: setupRun,
  },
}));

const asRepo = (fields: Partial<Repo>) => fields as Repo;

describe('WorktreeDepSetup.depOverrides', () => {
  it('normalizes a repo row into the pure dep-policy override shape', () => {
    const setup = new WorktreeDepSetup(new WorktreeActivity());
    const overrides = setup.depOverrides(
      asRepo({
        installCommand: 'pnpm install',
        skipInstall: true,
        setupCommand: 'pnpm db:setup',
        syncPaths: '.env*',
        sharedDirs: 'data:uploads',
      })
    );

    expect(overrides).toEqual({
      installCommand: 'pnpm install',
      skipInstall: true,
      setupCommand: 'pnpm db:setup',
      syncPaths: '.env*',
      sharedDirs: 'data:uploads',
    });
  });

  it('yields an empty override set without a repo row (defaults stay policy-owned)', () => {
    const setup = new WorktreeDepSetup(new WorktreeActivity());
    expect(setup.depOverrides(null)).toEqual({});
    expect(setup.depOverrides(undefined)).toEqual({});
  });
});

describe('WorktreeDepSetup.setupFlowWorktreeIfNeeded (the reuse gate)', () => {
  const activity = {
    lifecycle: vi.fn(async () => ({ data: undefined, meta: undefined })),
    touchNode: vi.fn(async () => undefined),
  } as unknown as WorktreeActivity;
  const ctx = { flow: { id: 'flow-1' } } as unknown as FlowCtx;
  const target = { dir: '/worktrees/flow-1', hub: '/repo', nodeId: 'node-1' };

  let setup: WorktreeDepSetup;
  let setupSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    vi.clearAllMocks();
    eventFindFirst.mockResolvedValue(null);
    setupRun.mockResolvedValue({ ok: true, actions: [] });
    setup = new WorktreeDepSetup(activity);
    setupSpy = vi.spyOn(setup, 'setupFlowWorktree').mockResolvedValue(null);
  });

  it('a fresh worktree always runs the policy — no history query needed', async () => {
    await setup.setupFlowWorktreeIfNeeded(ctx, { ...target, reused: false });

    expect(setupSpy).toHaveBeenCalledTimes(1);
    expect(eventFindFirst).not.toHaveBeenCalled();
  });

  it('a reuse skips the policy when the last recorded pass is deps_ready', async () => {
    eventFindFirst.mockResolvedValue({ code: EVENT_CODE.WORKTREE_DEPS_READY });

    await setup.setupFlowWorktreeIfNeeded(ctx, { ...target, reused: true });

    expect(setupSpy).not.toHaveBeenCalled();
  });

  it('a reuse re-runs the policy when the last recorded pass is deps_failed', async () => {
    eventFindFirst.mockResolvedValue({ code: EVENT_CODE.WORKTREE_DEPS_FAILED });

    await setup.setupFlowWorktreeIfNeeded(ctx, { ...target, reused: true });

    expect(setupSpy).toHaveBeenCalledWith(ctx, { ...target, reused: true });
  });

  it('a reuse re-runs the policy after an interrupted pass (a start with no landed outcome)', async () => {
    eventFindFirst.mockResolvedValue({ code: EVENT_CODE.WORKTREE_DEPS_STARTED });

    await setup.setupFlowWorktreeIfNeeded(ctx, { ...target, reused: true });

    expect(setupSpy).toHaveBeenCalledTimes(1);
  });

  it('a reuse skips on unknown history (no recorded pass — the ensure predates the vocabulary)', async () => {
    eventFindFirst.mockResolvedValue(null);

    await setup.setupFlowWorktreeIfNeeded(ctx, { ...target, reused: true });

    expect(setupSpy).not.toHaveBeenCalled();
  });
});

describe('WorktreeDepSetup — the pipeline\u2019s step lifecycle becomes coded feed events', () => {
  const activity = {
    lifecycle: vi.fn(async (_flowId: string, _nodeId: string | null, extra?: Record<string, unknown>) => ({
      data: extra,
      meta: { activityGroup: 'worktree' },
    })),
    touchNode: vi.fn(async () => undefined),
  } as unknown as WorktreeActivity;
  const ctx = { flow: { id: 'flow-1' } } as unknown as FlowCtx;

  beforeEach(() => {
    vi.clearAllMocks();
    eventFindFirst.mockResolvedValue(null);
  });

  it('each onStep started/finished pair emits its per-step code (and the duration)', async () => {
    setupRun.mockImplementation(async (input: { onStep?: (e: { kind: string; step: string; durationMs?: number }) => void }) => {
      input.onStep?.({ kind: 'started', step: 'cache_copy' });
      input.onStep?.({ kind: 'finished', step: 'cache_copy', durationMs: 1200 });
      input.onStep?.({ kind: 'started', step: 'install' });
      return { ok: true, actions: [] };
    });

    const result = await new WorktreeDepSetup(activity).setupFlowWorktree(ctx, {
      dir: '/worktrees/flow-1',
      hub: '/repo',
      nodeId: 'node-1',
    });

    expect(result).toBeNull(); // ok
    const calls = emitEvent.mock.calls as unknown as Array<
      [string, string | null, string, string, Record<string, unknown> | undefined, unknown, Record<string, unknown>]
    >;
    const stepStarts = calls.filter(
      call =>
        call[6]?.code === EVENT_CODE.WORKTREE_DEPS_CACHE_COPY_STARTED ||
        call[6]?.code === EVENT_CODE.WORKTREE_DEPS_INSTALL_STARTED
    );
    const stepEnds = calls.filter(call => call[6]?.code === EVENT_CODE.WORKTREE_DEPS_CACHE_COPY_FINISHED);
    expect(stepStarts.map(call => call[6]?.code)).toEqual([
      EVENT_CODE.WORKTREE_DEPS_CACHE_COPY_STARTED,
      EVENT_CODE.WORKTREE_DEPS_INSTALL_STARTED,
    ]);
    // the step identity rides the code — no `step` key in data; the finished
    // row carries the measured duration
    expect(stepStarts[0][4]).not.toHaveProperty('step');
    expect(stepEnds[0][4]).toMatchObject({ durationMs: 1200 });
    // the still-running install step has no finished row — the tracker's
    // "which step is running" answer
    expect(stepEnds).toHaveLength(1);
  });

  it('a pipeline failure still lands deps_failed with the note (non-fatal)', async () => {
    setupRun.mockResolvedValue({ ok: false, error: 'yarn install failed', actions: [] });

    const note = await new WorktreeDepSetup(activity).setupFlowWorktree(ctx, {
      dir: '/worktrees/flow-1',
      hub: '/repo',
      nodeId: 'node-1',
    });

    expect(note).toBe('worktree deps setup failed: yarn install failed');
    const calls = emitEvent.mock.calls as unknown as Array<
      [string, string | null, string, string, unknown, unknown, { code?: string }]
    >;
    expect(calls.some(call => call[6]?.code === EVENT_CODE.WORKTREE_DEPS_FAILED)).toBe(true);
  });
});
