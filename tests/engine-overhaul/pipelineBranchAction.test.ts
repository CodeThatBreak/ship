/**
 * H1 — the `pipeline` action's `branch` lever and explicit `nodeKey` routing
 * end-to-end through the flow-action route (pipeline-external-watch.md:
 * "pipeline action with `branch`"): the schema accepts both and the route
 * passes them through `triggerPipelineGate`. The chain feeds `branch` into
 * the run input's `branchName` (the gate's named-branch adoption lever), uses
 * an explicit `nodeKey` when supplied, and preserves the gate-key fallback
 * for poller/webhook callers. The duplicate-claim 409 pin lives in
 * tests/engine-overhaul/duplicateTrigger.test.ts and the triggerGateway
 * characterization and stay green.
 *
 * Runs against the isolated dockerized Postgres test database (AGENTS.md §1).
 */
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { assignTestDatabase, resetTestDatabase } from '../helpers/testDatabase';

assignTestDatabase();

const { db } = await import('@/lib/db/app');
const { flowEngine } = await import('@/lib/engine/flowEngine');
const { templateStore } = await import('@/lib/engine/templates/templateStore');
const { TRIGGER_SOURCE } = await import('@/lib/engine/runtime/triggers/constants/triggerSources');
const { ERROR_CODE } = await import('@/lib/errors');
const { FLOW_ACTION } = await import('@/constants/flow');
const { FlowHarness } = await import('@/tests/helpers/flowHarness');
const { registerFakeGitHost } = await import('@/tests/helpers/fakeGitHost');
const { POST } = await import('@/app/api/flows/[id]/action/route');

let harness: import('@/tests/helpers/flowHarness').FlowHarness;

beforeAll(async () => {
  await resetTestDatabase();
  registerFakeGitHost();
  harness = new FlowHarness({ db, flowEngine, templateStore });
});

afterEach(() => {
  vi.restoreAllMocks();
});

/** Invoke the route handler directly — params come as a Promise in Next 15. */
const callAction = (flowId: string, body: unknown): Promise<Response> =>
  POST(
    new Request(`http://localhost/api/flows/${flowId}/action`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ id: flowId }) }
  );

describe("the pipeline action's branch lever (H1)", () => {
  it('pipeline + branch: the route claims the gate and the run input carries branchName', async () => {
    // a manual-trigger gate: a cold flow the user attaches to explicitly
    // (J3/J4 — an auto gate would have started at creation, J1)
    const flowId = await harness.seedInlineFlow(
      [{ key: 'pipeline', def: 'nt_pipeline', trigger: { type: 'manual' } }],
      []
    );
    const runNode = vi.spyOn(flowEngine, 'runNode').mockResolvedValue('run_1');
    const postTerminal = vi.spyOn(flowEngine, 'postTerminal').mockResolvedValue();

    const res = await callAction(flowId, { action: FLOW_ACTION.PIPELINE, branch: 'feat/external' });
    expect(res.status).toBe(200);

    // the background run carries the branch into the gate input
    await vi.waitFor(() => expect(runNode).toHaveBeenCalledTimes(1));
    await vi.waitFor(() => expect(postTerminal).toHaveBeenCalledTimes(1));
    const [calledFlowId, nodeKey, input] = runNode.mock.calls[0] ?? [];
    expect(calledFlowId).toBe(flowId);
    expect(nodeKey).toBe('pipeline');
    expect(input).toMatchObject({
      branchName: 'feat/external',
      pipelineId: null,
      message: null,
      model: null,
    });
    // the claim went through the gateway's transition door
    const claims = flowEngine.transitions.records(flowId).filter(r => r.key === 'manualStage');
    expect(claims).toHaveLength(1);
    expect(postTerminal).toHaveBeenCalledTimes(1);
  });

  it('pipeline + nodeKey routes the action to the selected pipeline instance', async () => {
    const flowId = await harness.seedInlineFlow(
      [{ key: 'pipeline', def: 'nt_pipeline', trigger: { type: 'manual' } }],
      []
    );
    const gateKey = vi.spyOn(flowEngine, 'gateKey');
    const runNode = vi.spyOn(flowEngine, 'runNode').mockResolvedValue('run_1');
    const postTerminal = vi.spyOn(flowEngine, 'postTerminal').mockResolvedValue();

    const res = await callAction(flowId, {
      action: FLOW_ACTION.PIPELINE,
      nodeKey: 'pipeline',
    });
    expect(res.status).toBe(200);

    await vi.waitFor(() => expect(runNode).toHaveBeenCalledTimes(1));
    await vi.waitFor(() => expect(postTerminal).toHaveBeenCalledTimes(1));
    expect(gateKey).not.toHaveBeenCalled();
    expect(runNode.mock.calls[0]?.[1]).toBe('pipeline');
    expect(postTerminal).toHaveBeenCalledWith(flowId, 'pipeline');

    const claims = flowEngine.transitions.records(flowId).filter(r => r.key === 'manualStage');
    expect(claims).toHaveLength(1);
    expect(claims[0]).toMatchObject({ nodeKey: 'pipeline', actor: 'user' });
  });

  it('pipeline rejects an explicitly selected non-pipeline node before any claim', async () => {
    const flowId = await harness.seedInlineFlow(
      [
        { key: 'pipeline', def: 'nt_pipeline', trigger: { type: 'manual' } },
        { key: 'build', def: 'nt_build', trigger: { type: 'manual' } },
      ],
      []
    );
    const runNode = vi.spyOn(flowEngine, 'runNode').mockResolvedValue('run_1');

    const res = await callAction(flowId, { action: FLOW_ACTION.PIPELINE, nodeKey: 'build' });
    expect(res.status).toBe(400);
    const body: unknown = await res.json();
    expect(body).toMatchObject({
      code: ERROR_CODE.INVALID_INPUT,
      error: expect.stringContaining('not a pipeline node'),
    });
    expect(runNode).not.toHaveBeenCalled();
    expect(flowEngine.transitions.records(flowId).filter(r => r.key === 'manualStage')).toHaveLength(0);
  });

  it.each([TRIGGER_SOURCE.POLLER, TRIGGER_SOURCE.WEBHOOK])(
    'omitting nodeKey preserves the gateKey fallback for %s callers',
    async source => {
      const flowId = await harness.seedInlineFlow(
        [{ key: 'pipeline', def: 'nt_pipeline', trigger: { type: 'manual' } }],
        []
      );
      const gateKey = vi.spyOn(flowEngine, 'gateKey');
      const runNode = vi.spyOn(flowEngine, 'runNode').mockResolvedValue('run_1');
      const postTerminal = vi.spyOn(flowEngine, 'postTerminal').mockResolvedValue();

      const result = await flowEngine.chain.triggerPipelineGate(flowId, undefined, undefined, source);
      expect(result.started).toBe(true);

      await vi.waitFor(() => expect(runNode).toHaveBeenCalledTimes(1));
      await vi.waitFor(() => expect(postTerminal).toHaveBeenCalledTimes(1));
      expect(gateKey).toHaveBeenCalledOnce();
      expect(gateKey).toHaveBeenCalledWith(flowId);
      expect(runNode.mock.calls[0]?.[1]).toBe('pipeline');
      const claims = flowEngine.transitions.records(flowId).filter(r => r.key === 'manualStage');
      expect(claims).toHaveLength(1);
      expect(claims[0]?.nodeKey).toBe('pipeline');
    }
  );

  it('pipeline + message passes developer direction into the gate input', async () => {
    const flowId = await harness.seedInlineFlow(
      [{ key: 'pipeline', def: 'nt_pipeline', trigger: { type: 'manual' } }],
      []
    );
    const runNode = vi.spyOn(flowEngine, 'runNode').mockResolvedValue('run_1');
    const postTerminal = vi.spyOn(flowEngine, 'postTerminal').mockResolvedValue();

    const res = await callAction(flowId, {
      action: FLOW_ACTION.PIPELINE,
      message: 'Fix the flaky integration test first.',
    });
    expect(res.status).toBe(200);

    await vi.waitFor(() => expect(runNode).toHaveBeenCalledTimes(1));
    await vi.waitFor(() => expect(postTerminal).toHaveBeenCalledTimes(1));
    expect(runNode.mock.calls[0]?.[2]).toMatchObject({
      message: 'Fix the flaky integration test first.',
    });
  });

  it('pipeline without nodeKey or branch keeps the gate fallback and null branch input', async () => {
    const flowId = await harness.seedInlineFlow(
      [{ key: 'pipeline', def: 'nt_pipeline', trigger: { type: 'manual' } }],
      []
    );
    const runNode = vi.spyOn(flowEngine, 'runNode').mockResolvedValue('run_1');
    const postTerminal = vi.spyOn(flowEngine, 'postTerminal').mockResolvedValue();

    const res = await callAction(flowId, { action: FLOW_ACTION.PIPELINE });
    expect(res.status).toBe(200);

    await vi.waitFor(() => expect(runNode).toHaveBeenCalledTimes(1));
    await vi.waitFor(() => expect(postTerminal).toHaveBeenCalledTimes(1));
    expect(runNode.mock.calls[0]?.[1]).toBe('pipeline');
    expect(runNode.mock.calls[0]?.[2]).toMatchObject({ branchName: null });
    const claims = flowEngine.transitions.records(flowId).filter(r => r.key === 'manualStage');
    expect(claims).toHaveLength(1);
    expect(claims[0]?.nodeKey).toBe('pipeline');
  });
});
