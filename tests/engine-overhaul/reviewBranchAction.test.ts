/**
 * C1/C2 — the `review` action's `branch` lever end-to-end through the
 * flow-action route (review-standalone-flows.md, the case matrix): the schema
 * accepts the branch, the route passes it through `triggerReview`, and the
 * chain feeds it into the run input's `branchName` (the MrTargetResolver
 * adoption lever) — the poller and chat callers pass no branch and review as
 * before (branchName null, byte-identical). The duplicate-claim pin lives in
 * tests/engine-overhaul/triggerGateway.test.ts and stays green.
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

describe("the review action's branch lever (C1/C2)", () => {
  it("review + branch: the route claims the review and the run input carries branchName", async () => {
    // manual trigger: the cold standalone review runs only when the user
    // names its branch (an auto entry review without a source is the E3 shape)
    const flowId = await harness.seedInlineFlow([{ key: "review", def: "nt_review", trigger: { type: "manual" } }], []);
    const runNode = vi.spyOn(flowEngine, "runNode").mockResolvedValue("run_1");
    const postTerminal = vi.spyOn(flowEngine, "postTerminal").mockResolvedValue();

    const res = await callAction(flowId, { action: FLOW_ACTION.REVIEW, branch: "feat/external" });
    expect(res.status).toBe(200);

    // the background run carries the branch into the review input
    await vi.waitFor(() => expect(runNode).toHaveBeenCalledTimes(1));
    const [calledFlowId, nodeKey, input] = runNode.mock.calls[0] ?? [];
    expect(calledFlowId).toBe(flowId);
    expect(nodeKey).toBe("review");
    expect(input).toMatchObject({ instructions: null, branchName: "feat/external", model: null });
    // the claim went through the gateway's transition door
    const claims = flowEngine.transitions.records(flowId).filter((r) => r.key === "manualStage");
    expect(claims).toHaveLength(1);
    expect(postTerminal).toHaveBeenCalledTimes(1);
  });

  it("review without branch keeps the run input's branchName null (SDLC/chat parity)", async () => {
    const flowId = await harness.seedInlineFlow([{ key: "review", def: "nt_review", trigger: { type: "manual" } }], []);
    const runNode = vi.spyOn(flowEngine, "runNode").mockResolvedValue("run_1");
    vi.spyOn(flowEngine, "postTerminal").mockResolvedValue();

    const res = await callAction(flowId, { action: FLOW_ACTION.REVIEW });
    expect(res.status).toBe(200);

    await vi.waitFor(() => expect(runNode).toHaveBeenCalledTimes(1));
    expect(runNode.mock.calls[0]?.[2]).toMatchObject({ branchName: null });
  });
});
