/**
 * F4 (review-standalone-flows.md): the comment-bounce lifecycle copy is
 * node-neutral — it names the WAITING node key (the debounced-comments
 * listener that holds the wait: `resolve` in the SDLC chain, `review` in a
 * standalone review template) and carries no "then the pipeline gate" tail
 * (a standalone flow may have no gate at all). Both bounce call sites are
 * covered: the poller's `checkDiscussions` and the ingestor's webhook path.
 *
 * Runs against the isolated dockerized Postgres test database
 * (AGENTS.md §1 — never a demo/real DB).
 */
import type { HostComment } from "@/lib/engine/ports/gitHost";
import type { ProcessLock } from "@/lib/engine/runtime/locks/processLock";
import type { FlowRow } from "@/lib/db/rows";
import { beforeAll, describe, expect, it } from "vitest";
import { assignTestDatabase, resetTestDatabase } from "../helpers/testDatabase";

assignTestDatabase();

const { db } = await import("@/lib/db/app");
const { flowEngine } = await import("@/lib/engine/flowEngine");
const { templateStore } = await import("@/lib/engine/templates/templateStore");
const { FlowPoller } = await import("@/lib/engine/runtime/flowPoller");
const { FlowHarness } = await import("../helpers/flowHarness");
const { registerFakeGitHost } = await import("../helpers/fakeGitHost");

const gitHost = registerFakeGitHost();
const harness = new FlowHarness({ db, flowEngine, templateStore });

beforeAll(resetTestDatabase);

const hostComment = (id: string): HostComment => ({
  id,
  threadId: `thread_${id}`,
  body: "please fix the failing check",
  author: "reviewer",
  resolvable: true,
  resolved: false,
  system: false,
  createdAt: new Date().toISOString(),
});

/** Attach the flow-level MR the bounce paths resolve comments against. */
const attachMr = async (flowId: string, mrIid: number): Promise<void> => {
  await db.prisma.$executeRawUnsafe(
    `UPDATE flows SET mr_iid=$1, gitlab_project_id=4242 WHERE id=$2`,
    mrIid, flowId,
  );
};

/** The private per-MR discussion poll step, invoked directly with a minimal flow row. */
const checkDiscussions = (flowId: string, mrIid: number): Promise<void> => {
  const flow = {
    id: flowId,
    repoUrl: harness.repoUrl,
    executionMode: "cloud",
    mrIid,
  } as unknown as FlowRow;
  const poller = new FlowPoller({ held: true } as unknown as ProcessLock);
  return (poller as unknown as {
    checkDiscussions: (f: FlowRow, mrIid: number) => Promise<void>;
  }).checkDiscussions(flow, mrIid);
};

/** The one comment-bounce lifecycle event the flow's feed carries. */
const queuedMessage = async (flowId: string): Promise<string> => {
  const events = await harness.events(flowId, { type: "lifecycle" });
  const queued = events.map((e) => e.message).find((m) => m.includes("queued for"));
  if (!queued) throw new Error("expected the comment-bounce lifecycle event");
  return queued;
};

describe("the bounce copy names the waiting node (F4)", () => {
  it("the poller's discussion poll announces `resolve queued …` with no gate tail", async () => {
    const flowId = await harness.seedInlineFlow(
      [{ key: "resolve", def: "nt_resolve", trigger: { type: "debounced", minutes: 10, wait_for: "comments" } }],
      [],
    );
    const mr = gitHost.addChangeRequest({ sha: "sha_bounce_r" });
    await attachMr(flowId, mr);
    gitHost.setComments(mr, [hostComment("gl_f4_r")]);

    await checkDiscussions(flowId, mr);

    const queued = await queuedMessage(flowId);
    expect(queued).toContain("resolve queued for");
    expect(queued).toMatch(/\(\d+ min quiet\)$/);
    expect(queued).not.toContain("pipeline gate");
  });

  it("the poller's discussion poll announces `review queued …` for a review listener", async () => {
    const flowId = await harness.seedInlineFlow(
      [{ key: "review", def: "nt_review", trigger: { type: "debounced", minutes: 10, wait_for: "comments" } }],
      [],
    );
    const mr = gitHost.addChangeRequest({ sha: "sha_bounce_v" });
    await attachMr(flowId, mr);
    gitHost.setComments(mr, [hostComment("gl_f4_v")]);

    await checkDiscussions(flowId, mr);

    const queued = await queuedMessage(flowId);
    expect(queued).toContain("review queued for");
    expect(queued).not.toContain("pipeline gate");
  });

  it("the ingestor's webhook path announces the waiting node the same way", async () => {
    const flowId = await harness.seedInlineFlow(
      [{ key: "resolve", def: "nt_resolve", trigger: { type: "debounced", minutes: 10, wait_for: "comments" } }],
      [],
    );
    const mr = gitHost.addChangeRequest({ sha: "sha_bounce_w" });
    await attachMr(flowId, mr);

    await flowEngine.handleHostEvent({
      kind: "cr_comment",
      projectId: 4242,
      projectUrl: harness.repoUrl,
      crNumber: mr,
      comment: hostComment("gl_f4_w"),
    });

    const queued = await queuedMessage(flowId);
    expect(queued).toContain("resolve queued for");
    expect(queued).toMatch(/^new MR comment from reviewer — /);
    expect(queued).toMatch(/\(\d+ min quiet\)$/);
    expect(queued).not.toContain("pipeline gate");
  });
});
