import { beforeAll, describe, expect, it, vi } from 'vitest';
import { assignTestDatabase, resetTestDatabase } from '../../tests/helpers/testDatabase';
import { testAll, testGet, testRun } from '../../tests/helpers/rawTestDb';

assignTestDatabase();

const { FlowEngine } = await import('./flowEngine/flowEngine');
const { flowEngine } = await import('./flowEngine');
const { db } = await import('../db/app');
const { templateStore } = await import('./templates/templateStore');
const { FlowHarness, until } = await import('../../tests/helpers/flowHarness');
const { JobQueue } = await import('./runtime/jobs/jobQueue');
const { FlowStartHandler } = await import('./runtime/jobs/flowStartHandler');
const { JOB_KIND } = await import('./runtime/jobs/constants/jobVocabulary');

/** One harness per file: its task counter must stay monotonic across tests. */
const harness = new FlowHarness({ db, flowEngine, templateStore });

beforeAll(async () => {
  await resetTestDatabase();
});

describe('FlowEngine.handleHostEvent', () => {
  const engine = new FlowEngine();

  it('swallows pipeline gate errors so webhooks can ack (CR-044)', async () => {
    const flow = { id: 'flw_gateless' } as import('../db/rows').FlowRow;
    vi.spyOn(engine.ingest, 'findFlowByMR').mockResolvedValue(flow);
    vi.spyOn(engine.chain, 'triggerPipelineGate').mockImplementation(async () => {
      throw new Error('this flow template has no pipeline gate node');
    });

    await expect(
      engine.handleHostEvent({
        kind: 'pipeline',
        projectId: 1,
        projectUrl: 'https://gitlab.example/group/project',
        crNumber: 42,
        pipeline: { id: 9, status: 'failed' },
      })
    ).resolves.toBeUndefined();
  });

  it('E-R2: a failed pipeline on a gateless flow emits the status event and never attempts the gate trigger', async () => {
    const flowId = await harness.seedInlineFlow(
      [{ key: 'resolve', def: 'nt_resolve', trigger: { type: 'manual' } }],
      []
    );
    // point the flow at the webhook's MR (the findFlowByMR lookup)
    await testRun(`UPDATE flows SET gitlab_project_id=77, mr_iid=5 WHERE id=$1`, flowId);

    const trigger = vi.spyOn(flowEngine.chain, 'triggerPipelineGate');

    await flowEngine.handleHostEvent({
      kind: 'pipeline',
      projectId: 77,
      projectUrl: 'https://gitlab.example/group/project',
      crNumber: 5,
      pipeline: { id: 9, status: 'failed' },
    });

    // the useful status event still lands (gateless flows watch it too)…
    const pipelineEvents = await testAll<{ message: string }>(
      `SELECT message FROM events WHERE flow_id=$1 AND type='pipeline'`,
      flowId
    );
    expect(pipelineEvents).toHaveLength(1);
    expect(pipelineEvents[0]?.message).toContain('pipeline failed');
    // …but the gateless template gets NO trigger — the chain's gateless throw
    // never fires (the poller's E-R1 guard's webhook twin)
    expect(trigger).not.toHaveBeenCalled();
  });
});

describe('FlowEngine.start journal (T06)', () => {
  it('a failed start walk requeues the flow_start intent; the sweep retry completes it', async () => {
    const flowId = await harness.seedInlineFlow(
      [{ key: 'resolve', def: 'nt_resolve', trigger: { type: 'manual' } }],
      []
    );

    // fault injection: the first start walk attempt throws (the old
    // `void host.start(id)` shape stranded entry nodes `pending` here)
    const realStartNow = flowEngine.startNow.bind(flowEngine);
    const startNow = vi
      .spyOn(flowEngine, 'startNow')
      .mockRejectedValueOnce(new Error('start walk blew up'))
      .mockImplementation(realStartNow);
    try {
      await flowEngine.start(flowId);
      await until(async () => {
        const job = await testGet<{ status: string; attempts: number }>(
          `SELECT status, attempts FROM jobs WHERE kind='flow_start' AND flow_id=$1`,
          flowId
        );
        return job?.status === 'queued' && job.attempts === 1;
      }, 'the failed start intent to requeue');
      // entry node untouched, but the intent is durably queued — not silent
      expect(await harness.nodeStatus(flowId, 'resolve')).toBe('pending');

      // the sweep retry runs the real walk and completes the intent
      await testRun(`UPDATE jobs SET run_at = now() WHERE kind='flow_start' AND flow_id=$1`, flowId);
      const handler = new FlowStartHandler(flowEngine);
      await new JobQueue().sweepDue({ [JOB_KIND.FLOW_START]: async job => handler.handle(job) });
      expect(startNow).toHaveBeenCalledTimes(2);
      const job = await testGet<{ status: string }>(
        `SELECT status FROM jobs WHERE kind='flow_start' AND flow_id=$1`,
        flowId
      );
      expect(job?.status).toBe('done');
    } finally {
      startNow.mockRestore();
    }
  });
});
