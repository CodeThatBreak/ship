/**
 * T06 — the durable post-terminal follow-on journal: an advance whose
 * dispatch throws leaves its `edge_advance` intent queued (dedup key held)
 * for the worker sweep's idempotent re-drive; duplicate intents resolve
 * the one owning row; the flow-start journal retries the same way.
 */
import { testGet } from '@/tests/helpers/rawTestDb';
import { beforeAll, describe, expect, it } from 'vitest';
import { assignTestDatabase, resetTestDatabase } from '../../../../tests/helpers/testDatabase';

assignTestDatabase();

const { JobQueue } = await import('./jobQueue');
const { EdgeAdvanceJournal } = await import('./edgeAdvanceJournal');
const { EdgeAdvanceHandler } = await import('./edgeAdvanceHandler');
const { FlowStartHandler } = await import('./flowStartHandler');
const { JOB_KIND, EDGE_ADVANCE_MODE, JOB_STATUS } = await import('./constants/jobVocabulary');
const { edgeAdvanceDedupKey, flowStartDedupKey } = await import('./utils/jobDedupKeys');

beforeAll(resetTestDatabase);

const jobRow = (id: string) =>
  testGet<{ status: string; attempts: number; dedupKey: string | null }>(
    `SELECT status, attempts, dedup_key AS "dedupKey" FROM jobs WHERE id=$1`,
    id
  );

/** Make a backoff-requeued job due now (the sweep's clock is DB time). */
const makeDue = async (id: string): Promise<void> => {
  const { testRun } = await import('@/tests/helpers/rawTestDb');
  await testRun(`UPDATE jobs SET run_at = now() WHERE id=$1`, id);
};

describe('EdgeAdvanceJournal (T06)', () => {
  it('a failed dispatch requeues the intent; the sweep retry advances and completes it', async () => {
    const flowId = 'flw_t06_advance';
    const journal = new EdgeAdvanceJournal(new JobQueue());
    let calls = 0;
    const engine = {
      runPostTerminal: async () => {
        calls += 1;
        if (calls === 1) throw new Error('transient advance failure');
      },
      advanceEdges: async () => {},
      dispatchAfterApproval: async () => {},
    };
    const dedupKey = edgeAdvanceDedupKey(flowId, 'plan', EDGE_ADVANCE_MODE.POST_TERMINAL);

    // first dispatch: the follow-on throws — the intent must survive queued
    await expect(
      journal.run(flowId, 'plan', EDGE_ADVANCE_MODE.POST_TERMINAL, undefined, () => engine.runPostTerminal())
    ).rejects.toThrow('transient advance failure');
    const queued = await testGet<{ id: string; status: string; attempts: number }>(
      `SELECT id, status, attempts FROM jobs WHERE dedup_key=$1`,
      dedupKey
    );
    expect(queued?.status).toBe(JOB_STATUS.QUEUED);
    expect(queued?.attempts).toBe(1);
    if (!queued) throw new Error('expected the requeued advance intent');

    // the sweep re-drives it (handle now succeeds) — job completes, key freed
    await makeDue(queued.id);
    const handler = new EdgeAdvanceHandler(engine);
    const processed = await new JobQueue().sweepDue({
      [JOB_KIND.EDGE_ADVANCE]: async job => handler.handle(job),
    });
    expect(processed).toBe(1);
    expect(calls).toBe(2);
    const done = await jobRow(queued.id);
    expect(done?.status).toBe(JOB_STATUS.DONE);
    expect(done?.dedupKey).toBeNull();
  });

  it('duplicate intents resolve the one owning row and dispatch once', async () => {
    const flowId = 'flw_t06_dedup';
    const journal = new EdgeAdvanceJournal(new JobQueue());
    const first = await journal.intent(flowId, 'build', EDGE_ADVANCE_MODE.ADVANCE);
    const second = await journal.intent(flowId, 'build', EDGE_ADVANCE_MODE.ADVANCE);
    expect(second).toBe(first);

    let calls = 0;
    const work = async () => {
      calls += 1;
    };
    expect(await journal.dispatch(first, work)).toBe(true);
    // completed: a late dispatch of the same row defers (claim lost)
    expect(await journal.dispatch(first, work)).toBe(false);
    expect(calls).toBe(1);
  });

  it('a flow-start intent whose walk throws is requeued and retried by the sweep', async () => {
    const flowId = 'flw_t06_start';
    const jobs = new JobQueue();
    const { id } = await jobs.enqueue({
      kind: JOB_KIND.FLOW_START,
      flowId,
      dedupKey: flowStartDedupKey(flowId),
      payload: { flowId },
    });
    let calls = 0;
    const walked: string[] = [];
    const handler = new FlowStartHandler({
      startNow: async (f: string) => {
        calls += 1;
        if (calls === 1) throw new Error('graph blew up');
        walked.push(f);
      },
    });

    await jobs.sweepDue({ [JOB_KIND.FLOW_START]: async job => handler.handle(job) });
    const requeued = await jobRow(id);
    expect(requeued?.status).toBe(JOB_STATUS.QUEUED);
    expect(requeued?.attempts).toBe(1);

    await makeDue(id);
    await jobs.sweepDue({ [JOB_KIND.FLOW_START]: async job => handler.handle(job) });
    expect(walked).toEqual([flowId]);
    expect((await jobRow(id))?.status).toBe(JOB_STATUS.DONE);
  });
});
