/**
 * GateWaitLoop unit tests (T16 pipeline-node integrity): the fix grace with
 * budget > 1, episode identity in durable progress, deadline-before-fix,
 * typed cancel, the requested-pipeline selection, bounded host warnings and
 * the recovery poll bound. All collaborators are fakes — no DB, no host.
 */
import { describe, expect, it, vi } from 'vitest';
import type { NodeRow } from '../../../../db/rows';
import type { GitHostResolver, Pipeline } from '../../../ports/gitHost';
import type { FlowCtx } from '../../shared/runContext/types/flowContext';
import type { RunOutcome } from '../../shared/types/runOutcome';
import type { NodeSupport } from '../../shared/nodeSupport';
import { PipelineInput, type PipelineOutput } from './schema';
import type { GateProgress } from './types/gateProgress';
import { RunSupersededError } from '../../../errors/runSupersededError';

import type { GateProgressStore } from './gateProgressStore';

import { GateRecoveryBoundReachedError } from './gateRecoveryBoundReachedError';

await import('../../registry');
const { GateWaitLoop } = await import('./gateWaitLoop');

const EPISODE = 'att_episode_1';

const ctx = {
  flow: {
    id: 'flow_1',
    repoUrl: 'https://git.example.com/repo.git',
    executionMode: 'cloud',
    mrIid: 7,
    mrBranch: 'devflow/gate-unit',
  },
} as unknown as FlowCtx;

const node = { id: 'node_1', nodeKey: 'pipeline', attemptId: EPISODE } as unknown as NodeRow;

const pipe = (id: number, status: string): Pipeline => ({
  id,
  status,
  ref: 'main',
  sha: 'sha_head',
  webUrl: `https://git.example.com/p/${id}`,
});

interface Fixture {
  loop: InstanceType<typeof GateWaitLoop>;
  fix: ReturnType<typeof vi.fn>;
  finish: (outcome: RunOutcome) => Promise<RunOutcome>;
  saves: GateProgress[];
  lifecycle: string[];
  emitLifecycle: ReturnType<typeof vi.fn>;
  setStatus: (status: string | null) => void;
  setJobListError: (error: Error | null) => void;
}

const makeFixture = (opts: {
  pipelines: Pipeline[];
  headId: number;
  status?: string | null;
  listJobsError?: Error | null;
}): Fixture => {
  const pipelines = new Map(opts.pipelines.map(p => [p.id, p]));
  let headId = opts.headId;
  let status: string | null = opts.status ?? 'running';
  let listJobsError: Error | null = opts.listJobsError ?? null;

  const host = {
    getChangeRequest: vi.fn(async () => {
      const head = pipelines.get(headId);
      return {
        id: 'mr_7',
        number: 7,
        title: 'fake MR',
        state: 'opened',
        webUrl: 'https://git.example.com/mr/7',
        sourceBranch: 'devflow/gate-unit',
        targetBranch: 'main',
        sha: 'sha_head',
        headPipeline: head ? { id: head.id, status: head.status, webUrl: head.webUrl } : null,
        projectId: 1,
      };
    }),
    getPipeline: vi.fn(async (_repoUrl: string, id: number) => {
      const found = pipelines.get(id);
      if (!found) throw new Error(`unknown pipeline ${id}`);
      return found;
    }),
    listPipelineJobs: vi.fn(async () => {
      if (listJobsError) throw listJobsError;
      return [];
    }),
    playJob: vi.fn(async () => ({})),
    createCRPipeline: vi.fn(async () => {
      const created = pipe(900 + pipelines.size, 'created');
      pipelines.set(created.id, created);
      headId = created.id;
      return created;
    }),
    createPipeline: vi.fn(async () => {
      const created = pipe(800 + pipelines.size, 'created');
      pipelines.set(created.id, created);
      headId = created.id;
      return created;
    }),
  };

  const lifecycle: string[] = [];
  const emitLifecycle = vi.fn(async (_flowId: string, _nodeId: string, message: string) => {
    lifecycle.push(message);
  });
  const support = {
    nodeStatus: vi.fn(async () => status),
    nodeAttemptId: vi.fn(async () => EPISODE),
    emit: vi.fn(async () => undefined),
    emitLifecycle,
    heartbeatLeases: vi.fn(async () => undefined),
  } as unknown as NodeSupport;

  const saves: GateProgress[] = [];
  const progressStore = {
    save: vi.fn(async (_ctx: FlowCtx, _nodeId: string, progress: GateProgress) => {
      saves.push(JSON.parse(JSON.stringify(progress)) as GateProgress);
    }),
    load: vi.fn(async () => null),
  } as unknown as GateProgressStore;

  const fix = vi.fn(async () => undefined);
  const fixRunner = { fix } as unknown as ConstructorParameters<typeof GateWaitLoop>[2];
  const gitHosts = { forRepo: vi.fn(async () => host) } as unknown as GitHostResolver;
  const loop = new GateWaitLoop(support, gitHosts, fixRunner, progressStore, { pollMs: 1, timeoutMin: 5 });

  return {
    loop,
    fix,
    finish: async outcome => outcome,
    saves,
    lifecycle,
    emitLifecycle,
    setStatus: next => {
      status = next;
    },
    setJobListError: next => {
      listJobsError = next;
    },
  };
};

const runLoop = (
  fx: Fixture,
  args: { progress: GateProgress; config?: Record<string, unknown>; input?: PipelineInput; maxPolls?: number }
) =>
  fx.loop.run({
    ctx,
    node,
    input: args.input ?? PipelineInput.parse({}),
    config: args.config ?? { max_fix_attempts: 3 },
    label: 'pipeline',
    progress: args.progress,
    finish: fx.finish,
    maxPolls: args.maxPolls,
  });

const freshProgress = (): GateProgress => GateWaitLoop.fresh();

describe('GateWaitLoop grace with budget > 1 (T16 #1)', () => {
  it('spends at most one fix on a failed pipeline even with budget to spare', async () => {
    const fx = makeFixture({ pipelines: [pipe(7, 'failed')], headId: 7 });
    const progress = freshProgress();
    progress.deadlineAt = Date.now() + 60_000;

    // the fake head never moves (the fix push never lands a new pipeline);
    // bounded polls keep the test off the real 2-minute grace wall-clock
    await expect(runLoop(fx, { progress, maxPolls: 6 })).rejects.toBeInstanceOf(GateRecoveryBoundReachedError);

    expect(fx.fix).toHaveBeenCalledTimes(1);
    expect(fx.fix.mock.calls[0]?.[0]).toMatchObject({ pipelineId: 7, attempt: 1 });
    expect(progress.fixes).toBe(1);
    expect(progress.fixedIds).toEqual([7]);
  });

  it('an already-fixed failed head past grace expiry drops to the trigger branch instead of re-fixing', async () => {
    const fx = makeFixture({ pipelines: [pipe(7, 'failed')], headId: 7 });
    const progress = freshProgress();
    progress.attemptId = EPISODE;
    progress.fixedIds = [7];
    progress.fixes = 1;
    progress.fixWaitStart = Date.now() - 2 * 60_000 - 5_000; // grace expired
    progress.deadlineAt = Date.now() + 60_000;

    await expect(runLoop(fx, { progress, maxPolls: 1 })).rejects.toBeInstanceOf(GateRecoveryBoundReachedError);

    expect(fx.fix).not.toHaveBeenCalled();
    expect(progress.fixes).toBe(1);
    // F9 fired exactly once, at grace end
    expect(fx.lifecycle.filter(m => m.includes('did not move the MR head'))).toHaveLength(1);
  });
});

describe('GateWaitLoop episode identity (T16 #2)', () => {
  it('resets progress stamped with a different attempt instead of inheriting its deadline/budget', async () => {
    const fx = makeFixture({ pipelines: [pipe(7, 'success')], headId: 7 });
    const progress = freshProgress();
    progress.attemptId = 'att_previous_episode';
    progress.fixes = 3;
    progress.deadlineAt = Date.now() - 60_000; // long expired

    const outcome = await runLoop(fx, { progress });

    expect(outcome.status).toBe('done');
    expect(outcome.output).toMatchObject({ pipelineId: 7, fixes: 0 });
    // the reset snapshot was persisted stamped with the live episode
    expect(fx.saves[0]).toMatchObject({ attemptId: EPISODE, fixes: 0 });
    expect(fx.saves[0]?.deadlineAt).toBeGreaterThan(Date.now());
  });

  it('clears the durable progress on a terminal outcome', async () => {
    const fx = makeFixture({ pipelines: [pipe(7, 'success')], headId: 7 });
    const progress = freshProgress();
    progress.deadlineAt = Date.now() + 60_000;

    const outcome = await runLoop(fx, { progress });

    expect(outcome.status).toBe('done');
    const last = fx.saves[fx.saves.length - 1];
    expect(last).toMatchObject({ attemptId: null, fixes: 0, fixedIds: [], deadlineAt: null, watchedId: null });
  });

  it('adopts a legacy unstamped snapshot into the current episode', async () => {
    const fx = makeFixture({ pipelines: [pipe(7, 'success')], headId: 7 });
    const progress = freshProgress(); // attemptId null (pre-T16 blob shape)
    progress.deadlineAt = Date.now() + 60_000;
    progress.fixes = 1;

    const outcome = await runLoop(fx, { progress });

    expect(outcome.status).toBe('done');
    expect(outcome.output).toMatchObject({ fixes: 1 });
    expect(fx.saves[0]).toMatchObject({ attemptId: EPISODE, fixes: 1 });
  });
});

describe('GateWaitLoop deadline before fix (T16 #3)', () => {
  it('starts no fix run once the deadline has passed', async () => {
    const fx = makeFixture({ pipelines: [pipe(7, 'failed')], headId: 7 });
    const progress = freshProgress();
    progress.attemptId = EPISODE;
    progress.deadlineAt = Date.now() - 1_000;

    const outcome = await runLoop(fx, { progress });

    expect(fx.fix).not.toHaveBeenCalled();
    expect(outcome.status).toBe('failed');
    expect(outcome.output).toMatchObject({ pipelineId: 7, status: 'failed', timedOut: true, fixes: 0 });
  });
});

describe('GateWaitLoop cancel (T16 #5)', () => {
  it('throws the typed RunSupersededError when the node leaves running', async () => {
    const fx = makeFixture({ pipelines: [pipe(7, 'running')], headId: 7, status: 'cancelled' });
    const progress = freshProgress();
    progress.deadlineAt = Date.now() + 60_000;

    await expect(runLoop(fx, { progress })).rejects.toBeInstanceOf(RunSupersededError);
  });
});

describe('GateWaitLoop requested pipeline (T16 #4)', () => {
  it('honors input.pipelineId over a different MR head pipeline', async () => {
    const fx = makeFixture({ pipelines: [pipe(7, 'failed'), pipe(9, 'success')], headId: 7 });
    const progress = freshProgress();
    progress.deadlineAt = Date.now() + 60_000;

    const outcome = await runLoop(fx, { progress, input: PipelineInput.parse({ pipelineId: 9 }) });

    expect(fx.fix).not.toHaveBeenCalled();
    expect(outcome.status).toBe('done');
    expect(outcome.output).toMatchObject({ pipelineId: 9, status: 'success' });
  });
});

describe('GateWaitLoop host errors (T16 #6)', () => {
  it('warns once (bounded) when listing manual jobs fails, then times out as before', async () => {
    const fx = makeFixture({
      pipelines: [pipe(7, 'manual')],
      headId: 7,
      listJobsError: new Error('host unreachable'),
    });
    const progress = freshProgress();
    progress.attemptId = EPISODE;
    progress.deadlineAt = Date.now() - 1_000; // deadline terminal in the same poll

    const outcome = await runLoop(fx, { progress });

    expect(outcome.status).toBe('failed');
    expect(outcome.output).toMatchObject({ timedOut: true } satisfies Partial<PipelineOutput>);
    const warnings = fx.lifecycle.filter(m => m.includes('could not list manual jobs'));
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain('host unreachable');
  });
});
