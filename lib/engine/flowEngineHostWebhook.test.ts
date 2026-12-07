import { beforeAll, describe, expect, it, vi } from 'vitest';
import { assignTestDatabase, resetTestDatabase } from '../../tests/helpers/testDatabase';
import { testAll, testRun } from '../../tests/helpers/rawTestDb';

assignTestDatabase();

const { FlowEngine } = await import('./flowEngine/flowEngine');
const { flowEngine } = await import('./flowEngine');
const { db } = await import('../db/app');
const { templateStore } = await import('./templates/templateStore');
const { FlowHarness } = await import('../../tests/helpers/flowHarness');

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
    const harness = new FlowHarness({ db, flowEngine, templateStore });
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
