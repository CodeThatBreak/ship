/**
 * H1 — the `pipeline` action's `branch` lever end-to-end through the
 * flow-action route (pipeline-external-watch.md: "pipeline action with
 * `branch`"): the schema accepts the branch, the route passes it through
 * `triggerPipelineGate`, and the chain feeds it into the run input's
 * `branchName` (the gate's named-branch adoption lever) — the poller and
 * webhook callers pass no branch and resolve as before. The duplicate-claim
 * 409 pin lives in tests/engine-overhaul/duplicateTrigger.test.ts and the
 * triggerGateway characterization and stay green.
 *
 * Runs against the isolated dockerized Postgres test database (AGENTS.md §1).
 */
import { beforeAll, describe, expect, it, vi } from "vitest";

import { assignTestDatabase, resetTestDatabase } from "../helpers/testDatabase";

assignTestDatabase();

const { db } = await import("@/lib/db/app");
const { flowEngine } = await import("@/lib/engine/flowEngine");
const { templateStore } = await import("@/lib/engine/templates/templateStore");
const { FLOW_ACTION } = await import("@/constants/flow");
const { FlowHarness } = await import("@/tests/helpers/flowHarness");
const { registerFakeGitHost } = await import("@/tests/helpers/fakeGitHost");
const { POST } = await import("@/app/api/flows/[id]/action/route");

let harness: import("@/tests/helpers/flowHarness").FlowHarness;

beforeAll(async () => {
  await resetTestDatabase();
  registerFakeGitHost();
  harness = new FlowHarness({ db, flowEngine, templateStore });
});

/** Invoke the route handler directly — params come as a Promise in Next 15. */
const callAction = (flowId: string, body: unknown): Promise<Response> =>
  POST(
    new Request(`http://localhost/api/flows/${flowId}/action`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ id: flowId }) },
  );

describe("the pipeline action's branch lever (H1)", () => {
  it("pipeline + branch: the route claims the gate and the run input carries branchName", async () => {
    // a manual-trigger gate: a cold flow the user attaches to explicitly
    // (J3/J4 — an auto gate would have started at creation, J1)
    const flowId = await harness.seedInlineFlow([{ key: "pipeline", def: "nt_pipeline", trigger: { type: "manual" } }], []);
    const runNode = vi.spyOn(flowEngine, "runNode").mockResolvedValue("run_1");
    const postTerminal = vi.spyOn(flowEngine, "postTerminal").mockResolvedValue();

    const res = await callAction(flowId, { action: FLOW_ACTION.PIPELINE, branch: "feat/external" });
    expect(res.status).toBe(200);

    // the background run carries the branch into the gate input
    await vi.waitFor(() => expect(runNode).toHaveBeenCalledTimes(1));
    const [calledFlowId, nodeKey, input] = runNode.mock.calls[0] ?? [];
    expect(calledFlowId).toBe(flowId);
    expect(nodeKey).toBe("pipeline");
    expect(input).toMatchObject({
      branchName: "feat/external",
      pipelineId: null,
      guidance: null,
      model: null,
    });
    // the claim went through the gateway's transition door
    const claims = flowEngine.transitions.records(flowId).filter((r) => r.key === "manualStage");
    expect(claims).toHaveLength(1);
    expect(postTerminal).toHaveBeenCalledTimes(1);
  });

  it("pipeline + guidance passes developer direction into the gate input", async () => {
    const flowId = await harness.seedInlineFlow([{ key: "pipeline", def: "nt_pipeline", trigger: { type: "manual" } }], []);
    const runNode = vi.spyOn(flowEngine, "runNode").mockResolvedValue("run_1");
    vi.spyOn(flowEngine, "postTerminal").mockResolvedValue();

    const res = await callAction(flowId, {
      action: FLOW_ACTION.PIPELINE,
      guidance: "Fix the flaky integration test first.",
    });
    expect(res.status).toBe(200);

    await vi.waitFor(() => expect(runNode).toHaveBeenCalledTimes(1));
    expect(runNode.mock.calls[0]?.[2]).toMatchObject({
      guidance: "Fix the flaky integration test first.",
    });
  });

  it("pipeline without branch keeps the run input's branchName null (poller/webhook/chat parity)", async () => {
    const flowId = await harness.seedInlineFlow([{ key: "pipeline", def: "nt_pipeline", trigger: { type: "manual" } }], []);
    const runNode = vi.spyOn(flowEngine, "runNode").mockResolvedValue("run_1");
    vi.spyOn(flowEngine, "postTerminal").mockResolvedValue();

    const res = await callAction(flowId, { action: FLOW_ACTION.PIPELINE });
    expect(res.status).toBe(200);

    await vi.waitFor(() => expect(runNode).toHaveBeenCalledTimes(1));
    expect(runNode.mock.calls[0]?.[2]).toMatchObject({ branchName: null });
  });
});
