import { afterEach, describe, expect, it, vi } from 'vitest';

import type { NodeSupport } from '../../../nodes/shared/nodeSupport';

import { withHeartbeat } from './withHeartbeat';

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
