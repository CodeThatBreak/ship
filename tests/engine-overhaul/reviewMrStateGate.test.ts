/**
 * The D1 MR-state gate (review-standalone-flows.md): an MR merged/closed
 * BEFORE the run is a terminal `done` — comments 0, the explicit
 * "nothing to review" event, the `posted: 0` artifact, and ZERO agent spend
 * (the resolve F-R13 precedent; the CR is read for `diffRefs` anyway, so the
 * gate is free). An open MR keeps the unchanged run path (D2).
 *
 * Runs against the isolated dockerized Postgres test database
 * (AGENTS.md §1 — never a demo/real DB).
 */
import { testRun } from "@/tests/helpers/rawTestDb";
import { beforeAll, describe, expect, test } from "vitest";
import { assignTestDatabase, resetTestDatabase } from "../helpers/testDatabase";
import { FlowHarness } from "../helpers/flowHarness";
import { registerFakeAgentPort } from "../helpers/fakeAgentPort";
import { registerFakeGitHost } from "../helpers/fakeGitHost";

assignTestDatabase();

const { db } = await import("@/lib/db/app");
const { flowEngine } = await import("@/lib/engine/flowEngine");
const { templateStore } = await import("@/lib/engine/templates/templateStore");

const agent = registerFakeAgentPort((v) => db.setSetting("default_harness", v));
const gitHost = registerFakeGitHost();
const harness = new FlowHarness({ db, flowEngine, templateStore });

beforeAll(resetTestDatabase);

/** The review artifact the run path records (the gate reuses its shape). */
const latestReviewArtifact = async (flowId: string): Promise<{ kind: string; meta: unknown } | undefined> =>
  (await db.prisma.$queryRawUnsafe<{ kind: string; meta: unknown }[]>(
    `SELECT kind, meta FROM artifacts WHERE flow_id=$1 AND kind='review' ORDER BY created_at DESC LIMIT 1`,
    flowId,
  ))[0];

const reviewLifecycleEvents = async (flowId: string): Promise<string[]> => {
  const events = await harness.events(flowId, { nodeKey: "review", type: "lifecycle" });
  return events.map((e) => e.message);
};

/** Attach the flow-level MR the SDLC review resolves against. */
const attachMr = async (flowId: string, mrIid: number, branch: string): Promise<void> => {
  await testRun(`UPDATE flows SET mr_iid=$1, mr_branch=$2 WHERE id=$3`, mrIid, branch, flowId);
};

describe("the review MR-state gate (D1/D2)", () => {
  test("D1: an MR merged before the run completes done — zero agent spend, the event, posted: 0", async () => {
    const flowId = await harness.seedSdlcFlow();
    const mr = gitHost.addChangeRequest({ sha: "sha_1", state: "merged" });
    await attachMr(flowId, mr, "devflow/merged-before");

    const startsBefore = agent.calls.length;
    await harness.runStage(flowId, "review");

    expect(await harness.nodeStatus(flowId, "review")).toBe("done");
    expect(await harness.nodeOutput(flowId, "review")).toMatchObject({ comments: 0 });
    // zero agent spend — no run was started for the merged MR
    expect(agent.calls.length).toBe(startsBefore);
    expect(await reviewLifecycleEvents(flowId))
      .toContain(`MR !${mr} is merged/closed — nothing to review`);
    // the gate's artifact rides the existing review shape with posted: 0
    const artifact = await latestReviewArtifact(flowId);
    expect(artifact?.kind).toBe("review");
    expect(artifact?.meta).toMatchObject({ posted: 0, mrIid: mr });
  }, 15_000);

  test("D1: an MR closed before the run skips the agent the same way", async () => {
    const flowId = await harness.seedSdlcFlow();
    const mr = gitHost.addChangeRequest({ sha: "sha_1", state: "closed" });
    await attachMr(flowId, mr, "devflow/closed-before");

    const startsBefore = agent.calls.length;
    await harness.runStage(flowId, "review");

    expect(await harness.nodeStatus(flowId, "review")).toBe("done");
    expect(await harness.nodeOutput(flowId, "review")).toMatchObject({ comments: 0 });
    expect(agent.calls.length).toBe(startsBefore);
    expect(await reviewLifecycleEvents(flowId))
      .toContain(`MR !${mr} is merged/closed — nothing to review`);
  }, 15_000);

  test("D2: an open MR keeps the unchanged run path — no gate event, the agent runs", async () => {
    const flowId = await harness.seedSdlcFlow();
    const mr = gitHost.addChangeRequest({ sha: "sha_2", state: "opened" });
    await attachMr(flowId, mr, "devflow/open-review");

    agent.drainQueue();
    agent.pushRun({ status: "finished", result: "[]" }); // clean review — no findings
    await harness.runStage(flowId, "review");

    expect(await harness.nodeStatus(flowId, "review")).toBe("done");
    expect(await harness.nodeOutput(flowId, "review")).toMatchObject({ comments: 0 });
    expect(await reviewLifecycleEvents(flowId).then((msgs) =>
      msgs.filter((m) => m.includes("nothing to review")),
    )).toEqual([]);
  }, 15_000);
});
