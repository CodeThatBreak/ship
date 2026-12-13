/**
 * T06 — `advanceAfterMrCreate` is the ONE post-MR-create follow-on shared
 * by the inline dispatch and the worker sweep's re-claim path: advancing
 * the build's edges, then settling a gate the racing start-walk failed.
 */
import { describe, expect, it } from 'vitest';

const { SdlcChain } = await import('./sdlcChain');
const { NODE_STATUS } = await import('../../constants/nodeStatus');
import type { ChainHost } from './types/chainHost';

const makeChain = (over: Partial<ChainHost> = {}): { chain: InstanceType<typeof SdlcChain>; calls: string[] } => {
  const calls: string[] = [];
  const host = {
    advanceFrom: async (_flowId: string, fromKey: string) => {
      calls.push(`advance:${fromKey}`);
    },
    nodeStatus: async () => NODE_STATUS.PENDING,
    setNodeStatus: async (_flowId: string, nodeKey: string, key: string) => {
      calls.push(`set:${nodeKey}:${key}`);
      return true;
    },
    ...over,
  } as unknown as ChainHost;
  return { chain: new SdlcChain(host), calls };
};

describe('SdlcChain.advanceAfterMrCreate (T06)', () => {
  it('advances the build edges and resets a gate left failed by the racing start-walk', async () => {
    const gateStatuses = [NODE_STATUS.FAILED];
    const { chain, calls } = makeChain({
      nodeStatus: async () => gateStatuses.shift() ?? NODE_STATUS.RUNNING,
    });
    await chain.advanceAfterMrCreate('flw_chain', 'build', 'gate');
    expect(calls).toEqual(['advance:build', 'set:gate:gateReset', 'advance:build']);
  });

  it('advances once and leaves a healthy gate alone', async () => {
    const { chain, calls } = makeChain({
      nodeStatus: async () => NODE_STATUS.PENDING,
    });
    await chain.advanceAfterMrCreate('flw_chain', 'build', 'gate');
    expect(calls).toEqual(['advance:build']);
  });

  it('a gateless flow advances and skips the settle entirely', async () => {
    let statusReads = 0;
    const { chain, calls } = makeChain({
      nodeStatus: async () => {
        statusReads += 1;
        return NODE_STATUS.FAILED;
      },
    });
    await chain.advanceAfterMrCreate('flw_chain', 'build', null);
    expect(calls).toEqual(['advance:build']);
    expect(statusReads).toBe(0);
  });
});
