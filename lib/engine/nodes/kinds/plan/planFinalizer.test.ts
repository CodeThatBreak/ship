/**
 * T06 — a crash immediately after a plan approval must not strand the
 * chain: the finalizer approves the artifact, persists the edge-advance
 * intent, and only then registers the background dispatch. A dispatch
 * failure (or a process death before it runs) leaves the intent queued
 * for the sweep's re-drive.
 */
import { testGet, testRun } from '@/tests/helpers/rawTestDb';
import { beforeAll, describe, expect, it } from 'vitest';
import { assignTestDatabase, resetTestDatabase } from '../../../../../tests/helpers/testDatabase';

assignTestDatabase();

const { PlanFinalizer } = await import('./planFinalizer');
const { JobQueue } = await import('../../../runtime/jobs/jobQueue');
const { EdgeAdvanceHandler } = await import('../../../runtime/jobs/edgeAdvanceHandler');
const { JOB_KIND, JOB_STATUS } = await import('../../../runtime/jobs/constants/jobVocabulary');
const { edgeAdvanceDedupKey } = await import('../../../runtime/jobs/utils/jobDedupKeys');

beforeAll(resetTestDatabase);

describe('PlanFinalizer durable advance (T06)', () => {
  it('journals the advance intent before the bg dispatch; a failed dispatch is swept to completion', async () => {
    const flowId = 'flw_t06_plan';
    const order: string[] = [];
    const seenOpts: { nodeId?: string }[] = [];
    const support = {
      nodeByKey: async () => ({ id: 'node_plan_t06' }),
      latestArtifact: async (flowId: string, kind: string, opts?: { nodeId?: string }) => {
        seenOpts.push({ nodeId: opts?.nodeId });
        return { id: 'art_t06' };
      },
      approveArtifact: async () => {
        order.push('approve');
      },
    } as never;
    let captured: (() => Promise<void>) | null = null;
    let advanceCalls = 0;
    const host = {
      bg: (_flowId: string, _nodeKey: string | null, fn: () => Promise<void>) => {
        captured = fn;
        order.push('bg');
      },
      advanceFrom: async () => {},
      advanceEdges: async () => {
        advanceCalls += 1;
        order.push('advance');
        if (advanceCalls === 1) throw new Error('transient downstream failure');
      },
    };
    const finalizer = new PlanFinalizer(support, host);
    await finalizer.finalize(flowId, 'plan');

    // the artifact landed first, the bg dispatch was registered — and the
    // intent is ALREADY persisted (what survives a crash from here on)
    expect(order).toEqual(['approve', 'bg']);
    // T10: the finalizer resolves the planKey node and reads only ITS artifact
    expect(seenOpts).toEqual([{ nodeId: 'node_plan_t06' }]);
    const dedupKey = edgeAdvanceDedupKey(flowId, 'plan', 'advance');
    const intent = await testGet<{ id: string; status: string }>(
      `SELECT id, status FROM jobs WHERE dedup_key=$1`,
      dedupKey
    );
    expect(intent?.status).toBe(JOB_STATUS.QUEUED);
    const dispatch = captured as (() => Promise<void>) | null;
    if (!intent || !dispatch) throw new Error('expected a journaled intent and a captured dispatch');

    // the background dispatch fails once — the intent requeues, not strands
    await expect(dispatch()).rejects.toThrow('transient downstream failure');
    expect((await testGet<{ status: string }>(`SELECT status FROM jobs WHERE id=$1`, intent.id))?.status).toBe(
      JOB_STATUS.QUEUED
    );

    // the sweep re-drives the raw walk from the intent and completes it
    await testRun(`UPDATE jobs SET run_at = now() WHERE id=$1`, intent.id);
    const handler = new EdgeAdvanceHandler({
      runPostTerminal: async () => {},
      advanceEdges: host.advanceEdges,
      dispatchAfterApproval: async () => {},
    });
    await new JobQueue().sweepDue({ [JOB_KIND.EDGE_ADVANCE]: async job => handler.handle(job) });
    expect(advanceCalls).toBe(2);
    expect((await testGet<{ status: string }>(`SELECT status FROM jobs WHERE id=$1`, intent.id))?.status).toBe(
      JOB_STATUS.DONE
    );
  });
});
