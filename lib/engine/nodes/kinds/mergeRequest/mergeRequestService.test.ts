/**
 * Merge-request service: the description composed for a created change
 * request, and the gate/review reset that must not clobber running nodes.
 */
import { testGet, testRun } from "@/tests/helpers/rawTestDb";
import { registerFakeGitHost, type FakeGitHost, type GitHostCall } from "@/tests/helpers/fakeGitHost";
import { beforeAll, describe, expect, it } from "vitest";


import { assignTestDatabase, resetTestDatabase } from "../../../../../tests/helpers/testDatabase";

assignTestDatabase();


beforeAll(resetTestDatabase);
const { MergeRequestService } = await import("./mergeRequestService/mergeRequestService");
const { FlowRow, Task } = await import("../../../../db/rows");

const now = () => new Date().toISOString();

/** A flow context over real seeded rows — the description path reads the
 *  task, the node rows and the artifacts, so a bare object literal would miss
 *  what it is meant to prove. */
const seedFlow = async (
  flowId: string,
  summary: string,
  opts: {
    externalUrl?: string | null;
    branch?: string;
    nodes?: { key: string; output: Record<string, unknown> }[];
  } = {},
): Promise<{ flow: unknown; task: unknown }> => {
  const branch = opts.branch ?? `bugfix/${flowId}`;
  await testRun(
    `INSERT INTO tasks (id, type, key, summary, status, issue_type, priority, external_url)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
    `task_${flowId}`, "generic", `TST-${flowId}`, summary, "open", "task", "P2",
    opts.externalUrl === undefined ? "https://jira.example.com/browse/TST-1" : opts.externalUrl,
  );
  await testRun(
    `INSERT INTO flows (id, task_id, name, status, mr_branch, repo_url, created_at, updated_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
    flowId, `task_${flowId}`, flowId, "active", branch, "https://git.example.com/o/r", now(), now(),
  );
  for (const node of opts.nodes ?? []) {
    await testRun(
      `INSERT INTO nodes (id, flow_id, node_key, type, status, output, created_at, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7,$8)`,
      `n_${flowId}_${node.key}`, flowId, node.key, "agent", "done",
      JSON.stringify(node.output), now(), now(),
    );
  }
  const flow = FlowRow.parse({
    id: flowId,
    taskId: `task_${flowId}`,
    name: flowId,
    status: "active",
    mrUrl: null,
    mrIid: null,
    mrBranch: branch,
    repoUrl: "https://git.example.com/o/r",
    gitlabProjectId: null,
    executionMode: "local",
    repoId: null,
    templateId: null,
    triggerPayload: null,
    worktreeDir: null,
    worktreeBranch: null,
    kind: "sdlc",
    createdAt: now(),
    updatedAt: now(),
  });
  const task = Task.parse(await testGet(
    `SELECT id, key, summary, description, status, issue_type AS "issueType", priority,
            repo_url AS "repoUrl", parent_key AS "parentKey", external_url AS "externalUrl",
            raw, synced_at AS "syncedAt", type, fields
     FROM tasks WHERE id=$1`, `task_${flowId}`,
  ));
  return { flow, task };
};

const createsOf = (git: FakeGitHost): Extract<GitHostCall, { kind: "createChangeRequest" }>[] =>
  git.calls.filter((c): c is Extract<GitHostCall, { kind: "createChangeRequest" }> => c.kind === "createChangeRequest");

const saveDiffFact = async (flowId: string, nodeKey: string, stat: string): Promise<void> => {
  await testRun(
    `INSERT INTO artifacts (id, node_id, flow_id, kind, version, content, meta, status, created_at)
     VALUES ($1,$2,$3,'diff',1,$4,$5::jsonb,'draft',$6)`,
    `art_${flowId}_diff`, `n_${flowId}_${nodeKey}`, flowId, "diff --git a/x b/x\n+patch",
    JSON.stringify({ branch: "bugfix/tst-1", stat }), now(),
  );
};

describe("MergeRequestService.create — description", () => {
  const git = registerFakeGitHost();
  const svc = new MergeRequestService();

  it("composes task, diff stat, checklist and the task link into the created body", async () => {
    const flowId = "flw_desc_full";
    const { flow, task } = await seedFlow(flowId, "Refresh the session cookie", {
      nodes: [{ key: "build", output: { branch: "bugfix/tst-1", latestArtifact: "art_1" } }],
    });
    await saveDiffFact(flowId, "build", " src/auth.ts | 12 ++++++\n 1 file changed, 12 insertions(+)");
    await testRun(
      `INSERT INTO plan_steps (id, flow_id, position, title, status, origin, created_at, updated_at)
       VALUES ($1,$2,0,$3,'done','agent',$4,$4), ($5,$2,1,$6,'pending','agent',$4,$4)`,
      `step_${flowId}_a`, flowId, "Extract the refresh", now(),
      `step_${flowId}_b`, "Document the env var",
    );

    const before = createsOf(git).length;
    await svc.create({ flow, task } as never, undefined, { emitNodeKey: "build", skipGateReviewReset: true });

    const created = createsOf(git).slice(before)[0];
    const description = created?.input.description ?? "";
    expect(description).toContain("> Refresh the session cookie");
    expect(description).toContain("1 file changed, 12 insertions(+)");
    expect(description).toContain("- [x] Extract the refresh");
    expect(description).toContain("- [ ] Document the env var");
    expect(description).toContain(`[TST-${flowId}](https://jira.example.com/browse/TST-1)`);
    // the stat, never the raw patch
    expect(description).not.toContain("+patch");
    expect(description).not.toContain("null");
  });

  it("still creates an MR when the flow established nothing to quote", async () => {
    const flowId = "flw_desc_bare";
    const { flow, task } = await seedFlow(flowId, "Bare flow", { externalUrl: null });

    const before = createsOf(git).length;
    await svc.create({ flow, task } as never, undefined, { skipGateReviewReset: true });

    const created = createsOf(git).slice(before)[0];
    // a URL-less task must not render "Implements null" (the pre-rewrite body did)
    expect(created?.input.description).toContain("> Bare flow");
    expect(created?.input.description).not.toContain("null");
    expect(created?.input.description).not.toContain("## Changes");
  });
});

describe("MergeRequestService.resetGateReview", () => {
  it("skips running nodes and missing keys", async () => {
    const flowId = "flw_reset";
    await testRun(
      `INSERT INTO tasks (id, type, key, summary, status, issue_type, priority) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      "task_r", "generic", "TST-R", "reset test", "open", "task", "P2",
    );
    await testRun(
      `INSERT INTO flows (id, task_id, name, status, created_at, updated_at) VALUES ($1,$2,$3,$4,$5,$6)`,
      flowId, "task_r", "reset", "active", now(), now(),
    );
    await testRun(
      `INSERT INTO nodes (id, flow_id, node_key, type, status, created_at, updated_at) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      "n_gate", flowId, "ci_gate", "pipeline", "running", now(), now(),
    );
    await testRun(
      `INSERT INTO nodes (id, flow_id, node_key, type, status, created_at, updated_at) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      "n_review", flowId, "ai_review", "review", "done", now(), now(),
    );
    const svc = new MergeRequestService();
    await svc.resetGateReview(flowId, "ci_gate", "ai_review");
    expect((await testGet<{ status: string }>(`SELECT status FROM nodes WHERE id=$1`, "n_gate"))?.status).toBe("running");
    expect((await testGet<{ status: string }>(`SELECT status FROM nodes WHERE id=$1`, "n_review"))?.status).toBe("pending");
    await svc.resetGateReview(flowId, "missing_gate", null);
  });
});
