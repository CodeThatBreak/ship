/**
 * The gate-off Build path (node-trigger-approval-split plan §4.2/§4.3): a
 * build whose approval gate is off finalizes `done` and its MR creation
 * dispatches automatically through the registered `afterSuccess` effect —
 * the same journaled `mr_create` sequence the approval door uses, with the
 * CR-before-gate ordering on BOTH paths.
 *
 * Covered here:
 *  - gate off → done → automatic MR creation → the build→gate edge advances
 *    only after the MR lands (the gate starts, then is settled green).
 *  - commit-fix claims from `done` and returns to `done`; the approved path
 *    claims from `approved` and returns to `approved` (the handback target
 *    follows the enqueue-time gate snapshot).
 *  - exhausted commit-fix with the gate off → the build FAILS with a typed
 *    mr-failed event (no approval wording) and `approve_node` is refused.
 *  - chat refinement of an already-successful build does not re-advance
 *    downstream and does not double-enqueue MR creation (the wasSuccess
 *    guard).
 *  - reconciliation: a job-less, MR-less, gate-off `done` build is a visible
 *    failure (`mrFail` revert + typed event); fresh, MR-bearing, and
 *    journal-owned states are untouched (recency + guards).
 *
 * Runs against the isolated dockerized Postgres test database
 * (AGENTS.md §1 — never a demo/real DB).
 */
import { testAll, testGet, testRun } from "@/tests/helpers/rawTestDb";
import { beforeAll, describe, expect, test } from "vitest";
import { assignTestDatabase, resetTestDatabase } from "../helpers/testDatabase";
import { FlowHarness, until } from "../helpers/flowHarness";
import { registerFakeAgentPort } from "../helpers/fakeAgentPort";
import { registerFakeGitHost, type FakeGitHost } from "../helpers/fakeGitHost";
import { expectTransitionsDeclared } from "../helpers/transitionLogAssert";

assignTestDatabase();

const { db } = await import("@/lib/db/app");
const { flowEngine } = await import("@/lib/engine/flowEngine");
const { templateStore } = await import("@/lib/engine/templates/templateStore");
const { NODE_KEYS } = await import("@/lib/engine/constants/nodeKeys");
const { NODE_STATUS } = await import("@/lib/engine/constants/nodeStatus");
const { Reconciler } = await import("@/lib/engine/runtime/reconcile/reconciler");
const { JobQueue } = await import("@/lib/engine/runtime/jobs/jobQueue");
const { JOB_KIND } = await import("@/lib/engine/runtime/jobs/constants/jobVocabulary");
const { mrCreateDedupKey } = await import("@/lib/engine/runtime/jobs/utils/jobDedupKeys");
const { CommitError } = await import("@/lib/engine/nodes/kinds/mergeRequest/mergeRequestExports");

const agent = registerFakeAgentPort((v) => db.setSetting("default_harness", v));
const gitHost = registerFakeGitHost();
const harness = new FlowHarness({ db, flowEngine, templateStore });
const reconciler = new Reconciler();

beforeAll(resetTestDatabase);

const PLAN_TURN = JSON.stringify({
  reply: "Planned in two steps.",
  plan: {
    markdown: "# Plan\n\n1. First\n2. Second",
    steps: [
      { id: "s1", title: "First", detail: "d1", files: ["a.ts"] },
      { id: "s2", title: "Second", detail: "d2", files: ["b.ts"] },
    ],
  },
});

const BUILD_FENCE = 'built and pushed\n\n```json build-progress\n{"completed":["s1","s2"]}\n```';

const FIX_RESULT = {
  status: "finished" as const,
  result: "fixed the hooks and re-pushed",
  git: { branches: [{ branch: "b1" }] },
};

/**
 * plan (manual, gate on) → build (auto, gate OFF) → pipeline gate (auto,
 * wait_for pipeline). The only difference from the seeded SDLC template is
 * the build's approval gate.
 */
const seedGateOffFlow = (): Promise<string> =>
  harness.seedInlineFlow(
    [
      { key: "plan", def: "nt_plan", trigger: { type: "manual", wait_for_approval: true } },
      { key: "build", def: "nt_build", trigger: { type: "auto" } },
      { key: "pipeline", def: "nt_pipeline", trigger: { type: "auto", wait_for: "pipeline" } },
    ],
    [
      { from: "plan", to: "build" },
      { from: "build", to: "pipeline" },
    ],
  );

/** A lone gate-off build node (reconciliation fixtures need no chain). An
 *  upstream manual plan node keeps the build NON-entry-position — the A4
 *  authoring lint blocks a plan-source-less entry auto build at save, and an
 *  entry build fed by input_map would RUN at creation (no scripted outcome
 *  exists to give it); the fixtures place the build via engine calls. */
const seedBuildOnlyFlow = (): Promise<string> =>
  harness.seedInlineFlow(
    [
      { key: "plan", def: "nt_plan", trigger: { type: "manual" } },
      { key: "build", def: "nt_build", trigger: { type: "auto" } },
    ],
    [{ from: "plan", to: "build" }],
  );

/** A plan artifact authored by the plan node — the A9-unified, nodeType-
 *  filtered read the build's refine fallback (and the trigger) uses; the old
 *  fixture authored it on the build node, which the filtered read no longer
 *  reaches across to. */
const seedPlanArtifact = async (flowId: string): Promise<void> => {
  const planNode = (await testGet<{ id: string }>(
    `SELECT id FROM nodes WHERE flow_id=$1 AND node_key='plan'`, flowId,
  ))?.id;
  if (!planNode) throw new Error("fixture: no plan node row");
  await testRun(
    `INSERT INTO artifacts (id, node_id, flow_id, kind, version, content, meta, status, created_at)
     VALUES ($1,$2,$3,'plan',1,$4,NULL,'draft',$5)`,
    db.uid("art_"), planNode, flowId, "# Plan\n\n1. Only", db.now(),
  );
};

const mrIidOf = async (flowId: string): Promise<number | null> =>
  (await testGet<{ mrIid: number | null }>(`SELECT mr_iid AS "mrIid" FROM flows WHERE id=$1`, flowId))?.mrIid ?? null;

const mrCreateJob = async (flowId: string): Promise<{ count: number }[]> =>
  testAll<{ count: number }>(
    `SELECT count(*) AS count FROM jobs WHERE flow_id=$1 AND kind='mr_create'`, flowId,
  );

/** Script the fake host's create: the first `rejects` calls are hook
 *  rejections (a CommitError), the rest go through. */
const rejectFirstCreates = (host: FakeGitHost, rejects: number): (() => void) => {
  const client = (host as unknown as {
    client: { createChangeRequest: (input: unknown) => Promise<never> };
  }).client;
  const real = client.createChangeRequest.bind(client) as (input: unknown) => Promise<never>;
  let left = rejects;
  client.createChangeRequest = (input: unknown) =>
    left-- > 0
      ? Promise.reject(new CommitError("push rejected for branch b1", "pre-receive hook declined"))
      : real(input);
  return () => {
    client.createChangeRequest = real as typeof client.createChangeRequest;
  };
};

const createCallCount = (): number =>
  gitHost.calls.filter((c) => c.kind === "createChangeRequest").length;

/** A unique commit-fix branch per test — the fake host's CR list is global
 *  by branch name, so a reused name would adopt an earlier test's MR and
 *  never reach the commit-fix loop. */
let branchCounter = 0;
const nextBranch = (): string => `b1_cf_${++branchCounter}`;

describe("gate-off build automation (node-trigger-approval-split plan §4.2)", () => {
  test("gate off → done → MR created automatically → the gate starts", async () => {
    const flowId = await seedGateOffFlow();
    agent.pushRun({ status: "finished", result: PLAN_TURN });
    agent.pushRun({ status: "finished", result: PLAN_TURN });
    flowEngine.chats.sendChat(flowId, "plan", "plan this task");
    await until(
      async () => (await harness.nodeStatus(flowId, "plan")) === "awaiting_approval",
      "the plan turn to reach awaiting_approval",
    );
    agent.drainQueue();

    // the build auto-starts on the plan approval and finalizes done — no
    // approval click anywhere in this flow
    agent.pushRun({ status: "finished", result: BUILD_FENCE });
    const createsBefore = createCallCount();
    await flowEngine.approvals.approveNode(flowId, "plan");
    await until(
      async () => (await harness.nodeStatus(flowId, "build")) === "done",
      "the gate-off build to finish done",
      15_000,
    );
    expect(await harness.nodeStatus(flowId, "build")).toBe("done");

    // the afterSuccess effect created the MR through the journaled sequence
    await until(() => createCallCount() === createsBefore + 1, "the automatic MR creation", 10_000);
    expect(createCallCount()).toBe(createsBefore + 1);
    await until(async () => (await mrIidOf(flowId)) != null, "the flow MR row to persist");

    // the CR-before-gate invariant holds on the automatic path too: the
    // build→gate edge advanced only after creation landed
    await until(
      async () => (await harness.nodeStatus(flowId, "pipeline")) !== NODE_STATUS.PENDING,
      "the gate to start after the MR landed",
    );
    expect(await harness.nodeStatus(flowId, "pipeline")).toBe(NODE_STATUS.RUNNING);

    // settle the gate's wait loop so the test ends without a live poller
    const mrIid = await mrIidOf(flowId);
    if (mrIid == null) throw new Error("expected a persisted MR");
    gitHost.setHeadPipeline(mrIid, "success");
    await until(
      async () => (await harness.nodeStatus(flowId, "pipeline")) === NODE_STATUS.DONE,
      "the gate to go green",
      45_000,
    );
    expectTransitionsDeclared(flowEngine.transitions, flowId);
  }, 60_000);

  test("chat refinement of the successful build does not re-advance downstream nor double-enqueue MR creation", async () => {
    const flowId = await seedGateOffFlow();
    agent.pushRun({ status: "finished", result: PLAN_TURN });
    agent.pushRun({ status: "finished", result: PLAN_TURN });
    flowEngine.chats.sendChat(flowId, "plan", "plan this task");
    await until(
      async () => (await harness.nodeStatus(flowId, "plan")) === "awaiting_approval",
      "the plan turn to reach awaiting_approval",
    );
    agent.drainQueue();
    agent.pushRun({ status: "finished", result: BUILD_FENCE });
    await flowEngine.approvals.approveNode(flowId, "plan");
    await until(async () => (await mrIidOf(flowId)) != null, "the automatic MR to land", 15_000);
    await until(
      async () => (await harness.nodeStatus(flowId, "pipeline")) !== NODE_STATUS.PENDING,
      "the gate to start",
    );
    const gateStatusBefore = await harness.nodeStatus(flowId, "pipeline");
    const createsBefore = createCallCount();
    const jobsBefore = (await mrCreateJob(flowId))[0]?.count ?? 0;

    // a refine turn on the already-successful build: done → done
    agent.drainQueue();
    agent.pushRun({ status: "finished", result: "refined the build" });
    flowEngine.chats.sendChat(flowId, "build", "tighten the copy");
    await until(
      async () =>
        (await testAll<{ id: string }>(
          `SELECT id FROM messages WHERE flow_id=$1 AND role='assistant'`, flowId,
        )).length >= 1,
      "the refine turn to answer",
    );
    expect(await harness.nodeStatus(flowId, "build")).toBe("done");

    // the wasSuccess guard: no post-terminal dispatch → no edge advance and
    // no second mr_create intent
    expect(createCallCount()).toBe(createsBefore);
    expect((await mrCreateJob(flowId))[0]?.count).toBe(jobsBefore);
    expect(await harness.nodeStatus(flowId, "pipeline")).toBe(gateStatusBefore);
  }, 30_000);
});

describe("commit-fix across both terminals (node-trigger-approval-split plan §4.3)", () => {
  test("an automatic commit-fix claims from done and returns to done", async () => {
    const flowId = await seedGateOffFlow();
    await seedPlanArtifact(flowId);
    // the build's pushed branch — a fixture-built build would have pointed
    // the flow at it (the flow-level MR target the sequence creates from)
    const branch = nextBranch();
    await testRun(`UPDATE flows SET mr_branch=$1 WHERE id=$2`, branch, flowId);
    await harness.setNodeForFixture(flowId, "build", "done");

    const restore = rejectFirstCreates(gitHost, 1);
    try {
      agent.drainQueue();
      agent.pushRun(FIX_RESULT);
      flowEngine.chain.mrCreateSequence(flowId, "build");
      // the fix attempt runs (done → running → done), then creation lands
      await until(
        async () => (await harness.nodeStatus(flowId, "build")) === NODE_STATUS.DONE && (await mrIidOf(flowId)) != null,
        "the commit-fix loop to land the MR from the done terminal",
        15_000,
      );
      expect(await harness.nodeStatus(flowId, "build")).toBe(NODE_STATUS.DONE);
      expect(await mrIidOf(flowId)).not.toBeNull();
      const job = await testGet<{ status: string; dedupKey: string | null }>(
        `SELECT status, dedup_key AS "dedupKey" FROM jobs WHERE flow_id=$1 AND kind='mr_create'`, flowId,
      );
      expect(job?.status).toBe("done");
      expect(job?.dedupKey).toBeNull();
      const records = flowEngine.transitions.records(flowId);
      expect(records.some((r) => r.key === "commitFix")).toBe(true);
      // the fix run published its own done terminal — the handback row's
      // from-set (running/awaiting) missed, nothing overwrote the outcome
      expect(records.some((r) => r.key === "commitFixHandback")).toBe(false);
      expectTransitionsDeclared(flowEngine.transitions, flowId);

      // settle the gate's wait loop so later cases start without a live poller
      const mrIid = await mrIidOf(flowId);
      if (mrIid == null) throw new Error("expected a persisted MR");
      gitHost.setHeadPipeline(mrIid, "success");
      await until(
        async () => (await harness.nodeStatus(flowId, "pipeline")) === NODE_STATUS.DONE,
        "the gate to go green",
        45_000,
      );
    } finally {
      restore();
      agent.drainQueue();
    }
  }, 30_000);

  test("the approved commit-fix claims from approved and returns to approved", async () => {
    const flowId = await harness.seedSdlcFlow();
    const buildKey = await flowEngine.keyOfRole(flowId, NODE_KEYS.BUILD);
    if (!buildKey) throw new Error("expected a build node");
    await seedPlanArtifact(flowId);
    const branch = nextBranch();
    await testRun(`UPDATE flows SET mr_branch=$1 WHERE id=$2`, branch, flowId);
    await harness.setNodeForFixture(flowId, buildKey, "approved");

    const restore = rejectFirstCreates(gitHost, 1);
    try {
      agent.drainQueue();
      agent.pushRun(FIX_RESULT);
      flowEngine.chain.mrCreateSequence(flowId, buildKey);
      await until(
        async () => (await harness.nodeStatus(flowId, buildKey)) === NODE_STATUS.APPROVED && (await mrIidOf(flowId)) != null,
        "the commit-fix loop to land the MR from the approved terminal",
        15_000,
      );
      expect(await harness.nodeStatus(flowId, buildKey)).toBe(NODE_STATUS.APPROVED);
      // the gate-on fix run's outcome held at awaiting_approval and the
      // handback restored the approved terminal for the next attempt
      const records = flowEngine.transitions.records(flowId);
      expect(records.some((r) => r.key === "commitFixHandback" && r.to === NODE_STATUS.APPROVED)).toBe(true);
      expectTransitionsDeclared(flowEngine.transitions, flowId);

      const mrIid = await mrIidOf(flowId);
      if (mrIid == null) throw new Error("expected a persisted MR");
      gitHost.setHeadPipeline(mrIid, "success");
      await until(
        async () => (await harness.nodeStatus(flowId, NODE_KEYS.PIPELINE)) === NODE_STATUS.DONE,
        "the gate to go green",
        45_000,
      );
    } finally {
      restore();
      agent.drainQueue();
    }
  }, 60_000);

  test("exhausted commit-fix with the gate off fails the build — no approval action", async () => {
    const flowId = await seedGateOffFlow();
    await seedPlanArtifact(flowId);
    const branch = nextBranch();
    await testRun(`UPDATE flows SET mr_branch=$1 WHERE id=$2`, branch, flowId);
    // budget 1: the fix attempt runs, then the second rejection exhausts
    await testRun(
      `UPDATE nodes SET config=$1::jsonb WHERE flow_id=$2 AND node_key='build'`,
      JSON.stringify({ max_commit_fix_attempts: 1 }), flowId,
    );
    await harness.setNodeForFixture(flowId, "build", "done");

    const restore = rejectFirstCreates(gitHost, 99); // every create is a hook rejection
    try {
      agent.drainQueue();
      agent.pushRun(FIX_RESULT);
      flowEngine.chain.mrCreateSequence(flowId, "build");
      await until(
        async () => (await harness.nodeStatus(flowId, "build")) === NODE_STATUS.FAILED,
        "the exhausted commit-fix to fail the build",
        15_000,
      );
      expect(await harness.nodeStatus(flowId, "build")).toBe(NODE_STATUS.FAILED);
      const mrFailed = await harness.events(flowId, { type: "mr_failed" });
      expect(mrFailed.length).toBe(1);
      expect(mrFailed[0]?.message).toContain("MR creation failed");
      expect(mrFailed[0]?.message).toContain("retry");
      // gate-off wording: the approval affordance is gone, Retry is the path
      expect(mrFailed[0]?.message).not.toContain("Approve");

      // a failed build offers no approval action — the approve transition's
      // from-set (awaiting_approval) loses
      const approval = await flowEngine.approvals.approveNode(flowId, "build");
      expect(approval.started).toBe(false);

      // the journal recorded the outcome as a NORMAL terminal
      const job = await testGet<{ status: string; dedupKey: string | null }>(
        `SELECT status, dedup_key AS "dedupKey" FROM jobs WHERE flow_id=$1 AND kind='mr_create'`, flowId,
      );
      expect(job?.status).toBe("done");
      expect(job?.dedupKey).toBeNull();
      expectTransitionsDeclared(flowEngine.transitions, flowId);
    } finally {
      restore();
      agent.drainQueue();
    }
  }, 30_000);
});

describe("reconciliation of the gate-off done build (node-trigger-approval-split plan §4.3)", () => {
  const backdateBuild = (flowId: string): Promise<unknown> =>
    testRun(
      `UPDATE nodes SET updated_at = now() - interval '5 minutes' WHERE flow_id=$1 AND node_key='build'`,
      flowId,
    );

  const enqueueLiveMrCreate = async (flowId: string): Promise<void> => {
    const jobs = new JobQueue();
    await jobs.enqueue({
      kind: JOB_KIND.MR_CREATE,
      flowId,
      dedupKey: mrCreateDedupKey(flowId),
      payload: { flowId, emitNodeKey: "build", approvalRequired: false },
    });
  };

  test("a job-less, MR-less, settled done build is a visible failure", async () => {
    const flowId = await seedBuildOnlyFlow();
    await harness.setNodeForFixture(flowId, "build", "done");
    await backdateBuild(flowId);

    await reconciler.reconcileFlow(flowId);

    expect(await harness.nodeStatus(flowId, "build")).toBe(NODE_STATUS.FAILED);
    const event = await testGet<{ message: string }>(
      `SELECT message FROM events WHERE flow_id=$1 AND type='error' AND message LIKE '%no MR exists%'`,
      flowId,
    );
    expect(event?.message).toContain("reverted to failed");
    expect(event?.message).toContain("retry it to create the MR");
  }, 15_000);

  test("a fresh done build is untouched (the recency window)", async () => {
    const flowId = await seedBuildOnlyFlow();
    await harness.setNodeForFixture(flowId, "build", "done");

    await reconciler.reconcileFlow(flowId);

    expect(await harness.nodeStatus(flowId, "build")).toBe(NODE_STATUS.DONE);
  }, 15_000);

  test("a done build with a live mr_create journal is untouched — fresh and settled", async () => {
    for (const settle of [false, true]) {
      const flowId = await seedBuildOnlyFlow();
      await harness.setNodeForFixture(flowId, "build", "done");
      if (settle) await backdateBuild(flowId);
      await enqueueLiveMrCreate(flowId);

      await reconciler.reconcileFlow(flowId);

      expect(await harness.nodeStatus(flowId, "build"), settle ? "settled" : "fresh").toBe(NODE_STATUS.DONE);
    }
  }, 15_000);

  test("a done build whose flow has an MR is untouched", async () => {
    const flowId = await seedBuildOnlyFlow();
    await harness.setNodeForFixture(flowId, "build", "done");
    await backdateBuild(flowId);
    await testRun(`UPDATE flows SET mr_iid=42 WHERE id=$1`, flowId);

    await reconciler.reconcileFlow(flowId);

    expect(await harness.nodeStatus(flowId, "build")).toBe(NODE_STATUS.DONE);
  }, 15_000);

  test("a gate-ON build resting done is untouched (only the automatic path reverts)", async () => {
    const flowId = await harness.seedSdlcFlow();
    const buildKey = await flowEngine.keyOfRole(flowId, NODE_KEYS.BUILD);
    if (!buildKey) throw new Error("expected a build node");
    await harness.setNodeForFixture(flowId, buildKey, "done");
    await testRun(
      `UPDATE nodes SET updated_at = now() - interval '5 minutes' WHERE flow_id=$1 AND node_key=$2`,
      flowId, buildKey,
    );

    await reconciler.reconcileFlow(flowId);

    expect(await harness.nodeStatus(flowId, buildKey)).toBe(NODE_STATUS.DONE);
  }, 15_000);
});
