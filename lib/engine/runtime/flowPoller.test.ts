/**
 * Flow poller: pipeline status is tracked per branch fact, not flow-wide;
 * and the failed-pipeline gate trigger is contained to flows that HAVE a
 * gate node (E-R1 — the status event stays useful, no `poll:` error spam).
 */
import { beforeAll, afterEach, describe, expect, it, vi } from 'vitest';
import { testAll, testGet, testRun } from '@/tests/helpers/rawTestDb';

import type { ProcessLock } from './locks/processLock';
import type { FlowRow } from '../../db/rows';

const { db } = await import('../../db/app');
const { flowEngine } = await import('../flowEngine');
const { templateStore } = await import('../templates/templateStore');
const { FlowPoller } = await import('./flowPoller');
const { resetTestDatabase } = await import('@/tests/helpers/testDatabase');
const { FlowHarness } = await import('@/tests/helpers/flowHarness');
const { registerFakeGitHost } = await import('@/tests/helpers/fakeGitHost');
const { TRIGGER_SOURCE } = await import('./triggers/constants/triggerSources');

const now = () => new Date().toISOString();

const previousPipelineStatus = async (flowId: string, branchName?: string): Promise<string | null> => {
  const prev = branchName
    ? await testGet<{ data: unknown }>(
        `SELECT data FROM events WHERE flow_id=$1 AND type='pipeline' AND data->>'branchName'=$2 ORDER BY created_at DESC LIMIT 1`,
        flowId,
        branchName
      )
    : await testGet<{ data: unknown }>(
        `SELECT data FROM events WHERE flow_id=$1 AND type='pipeline' AND (data->>'branchName' IS NULL OR data->>'branchName'='') ORDER BY created_at DESC LIMIT 1`,
        flowId
      );
  if (!prev || !prev.data || typeof prev.data !== 'object') return null;
  const parsed = prev.data as { status?: unknown };
  return typeof parsed.status === 'string' ? parsed.status : null;
};

import { loggerSpies, resetLoggerSpies } from '@/tests/helpers/loggerMock';

vi.mock('@/lib/logging/logger', async () => {
  const { makeLoggerMock } = await import('@/tests/helpers/loggerMock');
  return { logger: makeLoggerMock(), moduleLogger: () => makeLoggerMock() };
});

describe('runTick containment', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('contains a rejecting tick, logs it, and still schedules the next tick', async () => {
    vi.useFakeTimers();
    resetLoggerSpies();
    const poller = new FlowPoller({ held: true } as unknown as ProcessLock);
    const tick = vi.fn().mockRejectedValue(new Error('db down'));
    (poller as unknown as { tick: () => Promise<void> }).tick = tick;
    const runTick = (poller as unknown as { runTick: (ms: number) => Promise<void> }).runTick.bind(poller);

    await expect(runTick(60_000)).resolves.toBeUndefined();
    expect(tick).toHaveBeenCalledTimes(1);
    expect(loggerSpies.warn).toHaveBeenCalledWith(
      expect.objectContaining({ err: expect.objectContaining({ message: 'db down' }) }),
      'tick phase failed'
    );

    // the failure did not break the loop: the next tick is scheduled and runs
    await vi.advanceTimersByTimeAsync(60_000);
    expect(tick).toHaveBeenCalledTimes(2);
  });

  it('stop() prevents new ticks and awaits the in-flight tick (T02 shutdown ordering)', async () => {
    vi.useFakeTimers();
    const poller = new FlowPoller({
      held: true,
      verifyHeld: async () => true,
    } as unknown as ProcessLock);
    let releaseTick: () => void = () => {};
    const tickGate = new Promise<void>(resolve => {
      releaseTick = resolve;
    });
    const tick = vi.fn().mockImplementation(async () => {
      await tickGate;
    });
    (poller as unknown as { tick: () => Promise<void> }).tick = tick;
    const runTick = (poller as unknown as { runTick: (ms: number) => Promise<void> }).runTick.bind(poller);

    const runPromise = runTick(60_000);
    expect(tick).toHaveBeenCalledTimes(1);

    let stopped = false;
    const stopPromise = poller.stop().then(() => {
      stopped = true;
    });
    // stop() must not resolve while the tick is still in flight — the
    // worker releases the writer lock only after this drains
    await Promise.resolve();
    expect(stopped).toBe(false);

    releaseTick();
    await stopPromise;
    await runPromise;
    expect(stopped).toBe(true);

    // drained + stopped: no further tick is scheduled
    await vi.advanceTimersByTimeAsync(120_000);
    expect(tick).toHaveBeenCalledTimes(1);
  });
});

describe('pipeline poll state per branch', () => {
  it('reads the latest pipeline event scoped to branchName', async () => {
    const flowId = 'flw_poll';
    await testRun(
      `INSERT INTO tasks (id, type, key, summary, status, issue_type, priority) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      'task_p',
      'generic',
      'TST-P',
      'poll',
      'open',
      'task',
      'P2'
    );
    await testRun(
      `INSERT INTO flows (id, task_id, name, status, created_at, updated_at) VALUES ($1,$2,$3,$4,$5,$6)`,
      flowId,
      'task_p',
      'poll',
      'active',
      now(),
      now()
    );
    await db.emitEvent(flowId, null, 'pipeline', 'a failed', { status: 'failed', branchName: 'a' });
    await db.emitEvent(flowId, null, 'pipeline', 'b success', { status: 'success', branchName: 'b' });
    expect(await previousPipelineStatus(flowId, 'a')).toBe('failed');
    expect(await previousPipelineStatus(flowId, 'b')).toBe('success');
    expect(await previousPipelineStatus(flowId, 'a')).not.toBe('success');
  });
});

describe('the failed-pipeline gate trigger containment (E-R1)', () => {
  const git = registerFakeGitHost();
  let harness: import('@/tests/helpers/flowHarness').FlowHarness;

  beforeAll(async () => {
    await resetTestDatabase();
    harness = new FlowHarness({ db, flowEngine, templateStore });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  /** The private per-MR poll step, invoked directly with a minimal flow row. */
  const checkPipeline = (flowId: string, repoUrl: string, mrIid: number): Promise<void> => {
    const flow = { id: flowId, repoUrl, executionMode: 'cloud' } as unknown as FlowRow;
    const poller = new FlowPoller({ held: true } as unknown as ProcessLock);
    return (
      poller as unknown as {
        checkPipeline: (f: FlowRow, mrIid: number, branchName?: string) => Promise<void>;
      }
    ).checkPipeline(flow, mrIid);
  };

  const pipelineEvents = (flowId: string) =>
    testAll<{ type: string; message: string }>(
      `SELECT type, message FROM events WHERE flow_id=$1 AND type='pipeline' ORDER BY created_at ASC`,
      flowId
    );

  it('a failed pipeline on a gateless flow emits the status event and never attempts the trigger', async () => {
    const mr = git.addChangeRequest({ sourceBranch: 'feature/x' });
    git.setHeadPipeline(mr, 'failed');
    const flowId = await harness.seedInlineFlow([{ key: 'resolve', def: 'nt_resolve' }], []);

    const trigger = vi.spyOn(flowEngine.chain, 'triggerPipelineGate');

    await checkPipeline(flowId, harness.repoUrl, mr);

    // the useful status event is still emitted (gateless flows watch it too)…
    const events = await pipelineEvents(flowId);
    expect(events).toHaveLength(1);
    expect(events[0]?.message).toContain('pipeline failed');
    // …but the gate trigger is skipped — the chain's gateless throw would
    // otherwise surface as a repeating `poll:` error event
    expect(trigger).not.toHaveBeenCalled();
    const errors = await testAll<{ message: string }>(
      `SELECT message FROM events WHERE flow_id=$1 AND type='error'`,
      flowId
    );
    expect(errors.some(e => e.message.includes('no pipeline gate node'))).toBe(false);
  });

  it('a failed pipeline on a gated flow still triggers the gate', async () => {
    const mr = git.addChangeRequest({ sourceBranch: 'feature/y' });
    const pipelineId = git.setHeadPipeline(mr, 'failed');
    const flowId = await harness.seedInlineFlow(
      [{ key: 'pipeline', def: 'nt_pipeline', trigger: { type: 'auto', wait_for: 'pipeline' } }],
      []
    );

    const trigger = vi
      .spyOn(flowEngine.chain, 'triggerPipelineGate')
      .mockImplementation(async (_flowId, id, _model, source) => {
        void _flowId;
        void id;
        expect(source).toBe(TRIGGER_SOURCE.POLLER);
        return { started: true };
      });

    await checkPipeline(flowId, harness.repoUrl, mr);

    expect(trigger).toHaveBeenCalledTimes(1);
    expect(trigger.mock.calls[0]?.[1]).toBe(pipelineId);
  });
});
