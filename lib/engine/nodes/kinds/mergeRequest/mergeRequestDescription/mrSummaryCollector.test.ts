/**
 * The MR summary collector: reads the rows a finished run already left behind
 * — the anchor node's published markdown, the diff fact's `--stat`, the plan
 * checklist — and degrades each source independently to "absent".
 */
import { testRun } from "@/tests/helpers/rawTestDb";
import { beforeAll, describe, expect, it } from "vitest";

import { assignTestDatabase, resetTestDatabase } from "../../../../../../tests/helpers/testDatabase";

assignTestDatabase();

beforeAll(resetTestDatabase);

const { MrSummaryCollector } = await import("./mrSummaryCollector");
const { nodeSupport } = await import("@/lib/composition/container");
const { PlanStepStore } = await import("../../../../runtime/planStepStore/planStepStore");

const now = () => new Date().toISOString();

/** The minimal flow context the collector reads (flow id + task). */
const ctxOf = (flowId: string): { flow: { id: string }; task: Record<string, unknown> } =>
  ({ flow: { id: flowId }, task: { key: "TST-1", type: "generic", summary: "collector test" } });

/** Seed task + flow + node rows; returns the node ids by key. */
const seedFlow = async (
  flowId: string,
  nodes: { key: string; output: Record<string, unknown> | null }[] = [],
): Promise<Record<string, string>> => {
  await testRun(
    `INSERT INTO tasks (id, type, key, summary, status, issue_type, priority) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
    `task_${flowId}`, "generic", `TST-${flowId}`, "collector test", "open", "task", "P2",
  );
  await testRun(
    `INSERT INTO flows (id, task_id, name, status, created_at, updated_at) VALUES ($1,$2,$3,$4,$5,$6)`,
    flowId, `task_${flowId}`, flowId, "active", now(), now(),
  );
  const ids: Record<string, string> = {};
  for (const node of nodes) {
    const id = `n_${flowId}_${node.key}`;
    ids[node.key] = id;
    await testRun(
      `INSERT INTO nodes (id, flow_id, node_key, type, status, output, created_at, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7,$8)`,
      id, flowId, node.key, "agent", "done",
      node.output ? JSON.stringify(node.output) : null, now(), now(),
    );
  }
  return ids;
};

const saveArtifact = async (
  flowId: string,
  nodeKey: string,
  kind: string,
  content: string,
  meta: Record<string, unknown> | null,
): Promise<void> => {
  await testRun(
    `INSERT INTO artifacts (id, node_id, flow_id, kind, version, content, meta, status, created_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8,$9)`,
    `art_${flowId}_${kind}`, `n_${flowId}_${nodeKey}`, flowId, kind, 1, content,
    meta ? JSON.stringify(meta) : null, "draft", now(),
  );
};

const seedStep = async (
  flowId: string,
  id: string,
  position: number,
  title: string,
  status: "pending" | "done",
): Promise<void> => {
  await testRun(
    `INSERT INTO plan_steps (id, flow_id, position, title, status, origin, created_at, updated_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
    id, flowId, position, title, status, "agent", now(), now(),
  );
};

const collector = (): InstanceType<typeof MrSummaryCollector> =>
  new MrSummaryCollector(nodeSupport, new PlanStepStore());

describe("MrSummaryCollector", () => {
  it("returns empty facts when the flow established nothing", async () => {
    await seedFlow("flw_empty");
    expect(await collector().collect(ctxOf("flw_empty") as never, null)).toEqual({
      agentSummary: null,
      diffStat: null,
      checklist: [],
    });
  });

  it("reads the anchor node's published markdown", async () => {
    await seedFlow("flw_anchor", [
      { key: "write_docs", output: { markdown: "  Documented the new env var.  " } },
    ]);
    const facts = await collector().collect(ctxOf("flw_anchor") as never, "write_docs");
    expect(facts.agentSummary).toBe("Documented the new env var.");
  });

  it("has no agent summary for the built-in build's output contract", async () => {
    // the build node publishes {branch, latestArtifact} — its prose is not persisted
    await seedFlow("flw_build_anchor", [
      { key: "build", output: { branch: "bugfix/x", latestArtifact: "art_1" } },
    ]);
    const facts = await collector().collect(ctxOf("flw_build_anchor") as never, "build");
    expect(facts.agentSummary).toBeNull();
  });

  it("has no agent summary when the anchor key is missing or unknown", async () => {
    await seedFlow("flw_no_anchor");
    expect((await collector().collect(ctxOf("flw_no_anchor") as never, null)).agentSummary).toBeNull();
    expect((await collector().collect(ctxOf("flw_no_anchor") as never, "ghost")).agentSummary).toBeNull();
  });

  it("reads the diff fact's stat and never its raw patch", async () => {
    await seedFlow("flw_diff", [{ key: "build", output: null }]);
    await saveArtifact("flw_diff", "build", "diff", "diff --git a/x b/x\n+secret\n", {
      branch: "bugfix/x",
      stat: " src/x.ts | 4 ++++\n 1 file changed, 4 insertions(+)",
    });
    const facts = await collector().collect(ctxOf("flw_diff") as never, "build");
    expect(facts.diffStat).toBe("src/x.ts | 4 ++++\n 1 file changed, 4 insertions(+)");
    expect(facts.diffStat).not.toContain("secret");
  });

  it("has no stat when the diff artifact's meta is missing or shapeless", async () => {
    await seedFlow("flw_bad_diff", [{ key: "build", output: null }]);
    await saveArtifact("flw_bad_diff", "build", "diff", "raw patch", null);
    expect((await collector().collect(ctxOf("flw_bad_diff") as never, "build")).diffStat).toBeNull();
  });

  it("reads the checklist in position order with its done state", async () => {
    await seedFlow("flw_steps");
    await seedStep("flw_steps", "s_b", 1, "second step", "pending");
    await seedStep("flw_steps", "s_a", 0, "first step", "done");
    const facts = await collector().collect(ctxOf("flw_steps") as never, null);
    expect(facts.checklist).toEqual([
      { title: "first step", done: true },
      { title: "second step", done: false },
    ]);
  });
});
