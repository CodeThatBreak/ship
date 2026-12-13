/**
 * T06 — `advanceAfterMrCreate` is the ONE post-MR-create follow-on shared
 * by the inline dispatch and the worker sweep's re-claim path: advancing
 * the build's edges, then settling a gate the racing start-walk failed.
 */
import { describe, expect, it } from 'vitest';

const { SdlcChain } = await import('./sdlcChain');
const { NODE_STATUS } = await import('../../constants/nodeStatus');
const { CommitError } = await import('../kinds/mergeRequest/mergeRequestExports');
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

describe('SdlcChain.runBuildCommitFix handback (T14)', () => {
  const transitions: { key: string; toStatus?: string }[] = [];
  const makeFixChain = (over: Partial<ChainHost> = {}): InstanceType<typeof SdlcChain> => {
    transitions.length = 0;
    const host = {
      emitLifecycle: async () => {},
      claimNode: async () => 'att_fix',
      runNode: async () => 'done',
      nodeStatus: async () => NODE_STATUS.AWAITING_APPROVAL,
      setNodeStatus: async (_flowId: string, _nodeKey: string, key: string, opts?: { toStatus?: string }) => {
        transitions.push({ key, toStatus: opts?.toStatus });
        return true;
      },
      ...over,
    } as unknown as ChainHost;
    return new SdlcChain(host);
  };
  const fixError = new CommitError('push rejected', 'hook failed: typecheck');

  it('hands back to approved after a published terminal (gate on)', async () => {
    const chain = makeFixChain();
    await chain.runBuildCommitFix('flw_fix', 'build', 'feat/mr', 1, 2, true, fixError);
    expect(transitions).toEqual([{ key: 'commitFixHandback', toStatus: NODE_STATUS.APPROVED }]);
  });

  it('hands back to done after a published terminal (gate off)', async () => {
    const chain = makeFixChain({ nodeStatus: async () => NODE_STATUS.DONE });
    await chain.runBuildCommitFix('flw_fix', 'build', 'feat/mr', 1, 2, false, fixError);
    expect(transitions).toEqual([{ key: 'commitFixHandback', toStatus: NODE_STATUS.DONE }]);
  });

  it('a THROWN fix run fails through stageError and is never handed back as success', async () => {
    const chain = makeFixChain({
      runNode: async () => {
        throw new Error('agent infra exploded');
      },
    });
    await expect(chain.runBuildCommitFix('flw_fix', 'build', 'feat/mr', 1, 2, true, fixError)).rejects.toThrow(
      'agent infra exploded'
    );
    expect(transitions).toEqual([{ key: 'stageError', toStatus: undefined }]);
  });

  it('a resolved run that published no terminal (still running) fails typed, no handback', async () => {
    const chain = makeFixChain({ nodeStatus: async () => NODE_STATUS.RUNNING });
    await expect(chain.runBuildCommitFix('flw_fix', 'build', 'feat/mr', 1, 2, true, fixError)).rejects.toThrow(
      'without publishing a terminal'
    );
    expect(transitions).toEqual([{ key: 'stageError', toStatus: undefined }]);
  });
});
