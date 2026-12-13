import { afterEach, describe, expect, it, vi } from 'vitest';

import type { NodeSupport } from '../../../nodes/shared/nodeSupport';

import { withHeartbeat } from './withHeartbeat';
import { loggerSpies, resetLoggerSpies } from '@/tests/helpers/loggerMock';

vi.mock('@/lib/logging/logger', async () => {
  const { makeLoggerMock } = await import('@/tests/helpers/loggerMock');
  return { logger: makeLoggerMock(), moduleLogger: () => makeLoggerMock() };
});

/** Stub NodeSupport — withHeartbeat touches only `heartbeatLeases`. */
const makeSupport = (): NodeSupport =>
  ({ heartbeatLeases: vi.fn(async () => undefined) }) as unknown as NodeSupport;

describe('withHeartbeat', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('heartbeats the node lease at the interval while work is pending', async () => {
    vi.useFakeTimers();
    const support = makeSupport();
    let resolveWork: (v: string) => void = () => undefined;
    const work = new Promise<string>(resolve => {
      resolveWork = resolve;
    });
    const pending = withHeartbeat(support, 'node_1', work, 5_000);

    await vi.advanceTimersByTimeAsync(15_000);
    expect(support.heartbeatLeases).toHaveBeenCalledTimes(3);
    expect(support.heartbeatLeases).toHaveBeenNthCalledWith(1, 'node_1', null);
    expect(support.heartbeatLeases).toHaveBeenNthCalledWith(3, 'node_1', null);

    resolveWork('done');
    await expect(pending).resolves.toBe('done');
  });

  it('stops heartbeating once the work resolves', async () => {
    vi.useFakeTimers();
    const support = makeSupport();
    let resolveWork: (v: string) => void = () => undefined;
    const work = new Promise<string>(resolve => {
      resolveWork = resolve;
    });
    const pending = withHeartbeat(support, 'node_2', work, 5_000);

    await vi.advanceTimersByTimeAsync(5_000);
    expect(support.heartbeatLeases).toHaveBeenCalledTimes(1);

    resolveWork('ok');
    await expect(pending).resolves.toBe('ok');
    await vi.advanceTimersByTimeAsync(20_000);
    expect(support.heartbeatLeases).toHaveBeenCalledTimes(1);
  });

  it('logs a failed heartbeat and keeps beating', async () => {
    vi.useFakeTimers();
    resetLoggerSpies();
    const support = {
      heartbeatLeases: vi.fn(async () => {
        throw new Error('lease down');
      }),
    } as unknown as NodeSupport;
    let resolveWork: (v: string) => void = () => undefined;
    const work = new Promise<string>(resolve => {
      resolveWork = resolve;
    });
    const pending = withHeartbeat(support, 'node_4', work, 5_000);

    await vi.advanceTimersByTimeAsync(10_000);
    expect(support.heartbeatLeases).toHaveBeenCalledTimes(2);
    expect(loggerSpies.warn).toHaveBeenCalledWith(
      expect.objectContaining({ nodeId: 'node_4', err: expect.objectContaining({ message: 'lease down' }) }),
      'lease heartbeat failed'
    );

    resolveWork('done');
    await expect(pending).resolves.toBe('done');
  });

  it('skips a beat while the previous heartbeat is still in flight', async () => {
    vi.useFakeTimers();
    let finishBeat: () => void = () => undefined;
    const heartbeat = vi.fn(
      () =>
        new Promise<void>(resolve => {
          finishBeat = resolve;
        })
    );
    const support = { heartbeatLeases: heartbeat } as unknown as NodeSupport;
    const work = new Promise<string>(() => undefined);
    void withHeartbeat(support, 'node_5', work, 5_000);

    await vi.advanceTimersByTimeAsync(5_000);
    expect(heartbeat).toHaveBeenCalledTimes(1);

    // the first beat has not settled: the next intervals are skipped
    await vi.advanceTimersByTimeAsync(15_000);
    expect(heartbeat).toHaveBeenCalledTimes(1);

    finishBeat();
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(heartbeat).toHaveBeenCalledTimes(2);
  });

  it('stops heartbeating after the work rejects and the rejection propagates', async () => {
    vi.useFakeTimers();
    const support = makeSupport();
    let rejectWork: (e: Error) => void = () => undefined;
    const work = new Promise<string>((_resolve, reject) => {
      rejectWork = reject;
    });
    const pending = withHeartbeat(support, 'node_3', work, 5_000);

    await vi.advanceTimersByTimeAsync(10_000);
    expect(support.heartbeatLeases).toHaveBeenCalledTimes(2);

    rejectWork(new Error('boom'));
    await expect(pending).rejects.toThrow('boom');
    await vi.advanceTimersByTimeAsync(20_000);
    expect(support.heartbeatLeases).toHaveBeenCalledTimes(2);
  });
});
