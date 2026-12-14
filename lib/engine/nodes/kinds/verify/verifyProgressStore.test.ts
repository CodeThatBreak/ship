/**
 * T10 — VerifyProgressStore scoping: two verify instances in one flow never
 * see each other's progress (deadline / fix budget). The stub support mirrors
 * the real NodeSupport filter: `latestArtifact` returns rows only for the
 * requested `nodeId`, so a store that forgot to scope would read the sibling.
 */
import { describe, expect, it } from 'vitest';

await import('../../registry');
const { VerifyProgressStore } = await import('./verifyProgressStore');
import type { FlowCtx } from '../../shared/runContext/types/flowContext';
import type { NodeSupport } from '../../shared/nodeSupport';
import type { VerifyProgress } from './schema';

const ctx = { flow: { id: 'flow-1' } } as unknown as FlowCtx;

const progress = (deadlineAt: number, fixes: number): VerifyProgress => ({
  phase: 'verifying',
  deadlineAt,
  lastEvent: null,
  fixes,
});

/** In-memory artifact rows keyed by owning node id, filtered like the DB. */
const scopedSupport = () => {
  const rowsByNode = new Map<string, VerifyProgress>();
  const seenOpts: { nodeId?: string }[] = [];
  const support = {
    latestArtifact: async (flowId: string, kind: string, opts?: { nodeId?: string }) => {
      seenOpts.push({ nodeId: opts?.nodeId });
      const meta = opts?.nodeId ? rowsByNode.get(opts.nodeId) : undefined;
      return meta ? { id: `art_${opts?.nodeId}`, version: 1, content: JSON.stringify(meta), meta } : null;
    },
    saveArtifact: async (nodeId: string, flowId: string, kind: string, content: string, meta?: unknown) => {
      rowsByNode.set(nodeId, meta as VerifyProgress);
      return { id: `art_${nodeId}`, version: 1 };
    },
  } as unknown as NodeSupport;
  return { support, seenOpts };
};

describe('VerifyProgressStore — node-instance scoping (T10)', () => {
  it('never returns a sibling verify node deadline or fix budget', async () => {
    const { support, seenOpts } = scopedSupport();
    const store = new VerifyProgressStore(support);

    await store.save(ctx, 'node-a', progress(111, 2));
    await store.save(ctx, 'node-b', progress(222, 0));

    expect(await store.load(ctx, 'node-a')).toMatchObject({ deadlineAt: 111, fixes: 2 });
    expect(await store.load(ctx, 'node-b')).toMatchObject({ deadlineAt: 222, fixes: 0 });
    expect(await store.load(ctx, 'node-c')).toBeNull();
    expect(seenOpts).toEqual([{ nodeId: 'node-a' }, { nodeId: 'node-b' }, { nodeId: 'node-c' }]);
  });

  it('reset arms only the owning instance', async () => {
    const { support } = scopedSupport();
    const store = new VerifyProgressStore(support);

    await store.save(ctx, 'node-a', progress(111, 3));
    await store.reset(ctx, 'node-b');

    expect(await store.load(ctx, 'node-a')).toMatchObject({ deadlineAt: 111, fixes: 3 });
    expect(await store.load(ctx, 'node-b')).toMatchObject({ deadlineAt: null, fixes: 0 });
  });
});
