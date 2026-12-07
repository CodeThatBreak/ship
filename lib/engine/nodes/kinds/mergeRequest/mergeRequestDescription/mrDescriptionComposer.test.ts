/**
 * The MR description composer: pure facts → markdown. These cases pin the
 * behavioural contract the service relies on — no fabricated sections, loud
 * caps, and neutralised host keywords in quoted agent prose.
 */
import { describe, expect, it } from "vitest";

import type { Task } from "../../../../../db/rows";
import { MrDescriptionComposer } from "./mrDescriptionComposer";
import {
  MR_AGENT_SUMMARY_CAP,
  MR_CHECKLIST_LINES,
  MR_DESCRIPTION_CAP,
  MR_DESCRIPTION_MARKER,
  MR_DESCRIPTION_SECTION,
  MR_DIFF_STAT_CAP,
} from "./constants/mrDescription";
import type { MrSummaryFacts } from "./types/mrSummaryFacts";

const task = (patch: Partial<Task> = {}): Task => ({
  id: "task_1",
  key: "DEMO-142",
  summary: "Refresh the session cookie in middleware",
  description: null,
  status: "open",
  issueType: "task",
  priority: "P2",
  prdText: "",
  figmaUrls: [],
  repoUrl: null,
  parentKey: null,
  externalUrl: "https://jira.example.com/browse/DEMO-142",
  syncedAt: null,
  type: "jira",
  fields: {},
  ...patch,
});

const facts = (patch: Partial<MrSummaryFacts> = {}): MrSummaryFacts => ({
  agentSummary: null,
  diffStat: null,
  checklist: [],
  ...patch,
});

const composer = new MrDescriptionComposer();

describe("MrDescriptionComposer", () => {
  it("fences every body between the refresh markers", () => {
    const body = composer.compose(task(), facts(), null);
    expect(body.startsWith(MR_DESCRIPTION_MARKER.BEGIN)).toBe(true);
    expect(body.endsWith(MR_DESCRIPTION_MARKER.END)).toBe(true);
  });

  it("renders only the task line and link when nothing upstream established anything", () => {
    const body = composer.compose(task(), facts(), null);
    expect(body).toContain("> Refresh the session cookie in middleware");
    expect(body).toContain("[DEMO-142](https://jira.example.com/browse/DEMO-142)");
    expect(body).not.toContain(`## ${MR_DESCRIPTION_SECTION.CHANGES}`);
    expect(body).not.toContain(`## ${MR_DESCRIPTION_SECTION.CHECKLIST}`);
    expect(body).not.toContain(`## ${MR_DESCRIPTION_SECTION.SUMMARY}`);
  });

  it("omits the task section instead of printing a null link", () => {
    const body = composer.compose(task({ externalUrl: null }), facts(), null);
    expect(body).not.toContain("null");
    expect(body).not.toContain(`## ${MR_DESCRIPTION_SECTION.TASK}`);
  });

  it("quotes the diff --stat and never the raw patch", () => {
    const body = composer.compose(task(), facts({
      diffStat: " apps/web/middleware.ts | 42 ++++++++---\n 1 file changed, 33 insertions(+), 9 deletions(-)",
    }), null);
    expect(body).toContain(`## ${MR_DESCRIPTION_SECTION.CHANGES}`);
    expect(body).toContain("```text");
    expect(body).toContain("1 file changed, 33 insertions(+), 9 deletions(-)");
  });

  it("marks checklist rows done and pending as they are", () => {
    const body = composer.compose(task(), facts({
      checklist: [
        { title: "Extract the refresh", done: true },
        { title: "Cover the expiry path", done: false },
      ],
    }), null);
    expect(body).toContain("- [x] Extract the refresh");
    expect(body).toContain("- [ ] Cover the expiry path");
  });

  it("summarises checklist rows past the display cap rather than truncating silently", () => {
    const checklist = Array.from({ length: 25 }, (_, i) => ({ title: `step ${i + 1}`, done: true }));
    const body = composer.compose(task(), facts({ checklist }), null);
    expect(body).toContain("- [x] step 20");
    expect(body).not.toContain("step 21");
    expect(body).toContain("… and 5 more steps");
  });

  it("includes the anchor run's published summary", () => {
    const body = composer.compose(task(), facts({
      agentSummary: "Rotated refreshToken handling into the middleware.",
    }), null);
    expect(body).toContain(`## ${MR_DESCRIPTION_SECTION.SUMMARY}`);
    expect(body).toContain("Rotated refreshToken handling into the middleware.");
  });

  it("caps a long agent summary loudly", () => {
    const body = composer.compose(task(), facts({ agentSummary: "x".repeat(MR_AGENT_SUMMARY_CAP + 100) }), null);
    expect(body).toContain("… [truncated to");
  });

  it("neutralises closing keywords in quoted agent prose", () => {
    const body = composer.compose(task(), facts({
      agentSummary: "This work Closes #12 and fixes other/repo#9 for good.",
    }), null);
    expect(body).toContain("\\Closes #12");
    expect(body).toContain("\\fixes other/repo#9");
  });

  it("strips the engine's own markers out of quoted content", () => {
    const body = composer.compose(task(), facts({
      agentSummary: `leading text ${MR_DESCRIPTION_MARKER.BEGIN} trailing text`,
    }), null);
    // exactly one begin/end pair — the fence the composer itself wrote
    expect(body.match(/<!-- devflow:summary:begin -->/g)).toHaveLength(1);
    expect(body.match(/<!-- devflow:summary:end -->/g)).toHaveLength(1);
  });

  it("names the branch fact when the MR targets one", () => {
    const body = composer.compose(task(), facts(), "feat/agent-a");
    expect(body).toContain("Branch: `feat/agent-a`");
  });

  it("keeps the body under the description cap and the fence intact when every block is maxed", () => {
    const body = composer.compose(task(), facts({
      agentSummary: "y".repeat(MR_AGENT_SUMMARY_CAP + 1),
      diffStat: "z".repeat(MR_DIFF_STAT_CAP + 1),
      checklist: Array.from({ length: MR_CHECKLIST_LINES }, (_, i) => ({ title: "z".repeat(200) + i, done: false })),
    }), null);
    expect(body.length).toBeLessThanOrEqual(MR_DESCRIPTION_CAP);
    // every variable block was capped on its own, loudly
    expect(body).toContain("… [truncated to");
    // the refresh fence survives — otherwise a later update could not find
    // the block it owns
    expect(body.endsWith(MR_DESCRIPTION_MARKER.END)).toBe(true);
  });
});
