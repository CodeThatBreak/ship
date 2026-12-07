import "server-only";

import type { Task } from "../../../../../db/rows";
import {
  MR_AGENT_SUMMARY_CAP,
  MR_CHECKLIST_LINES,
  MR_DESCRIPTION_CAP,
  MR_DESCRIPTION_MARKER,
  MR_DESCRIPTION_SECTION,
  MR_DIFF_STAT_CAP,
  MR_TASK_SUMMARY_CAP,
} from "./constants/mrDescription";
import type { MrChecklistItem, MrSummaryFacts } from "./types/mrSummaryFacts";
import { capMrBlock, neutraliseClosingKeywords, stripDescriptionMarkers } from "./utils/capMrBlock";

/**
 * Composes the change request's description from facts the flow has already
 * established — the task, the build's `git diff --stat`, the plan checklist
 * and (when the anchor node published one) its agent summary.
 *
 * Invariants upheld:
 * - PURE: facts in, markdown out. No DB, no git, no host I/O — so the body is
 *   trivially testable and can never fail an MR creation that would otherwise
 *   succeed.
 * - ABSENCE IS OMITTED, NEVER FABRICATED: a flow with no plan, no diff fact or
 *   no agent summary simply renders fewer sections. Nothing prints a
 *   placeholder like "null" (the pre-rewrite `Implements ${externalUrl}` did
 *   exactly that for a task without a URL).
 * - Every variable-length block is capped LOUDLY, and quoted agent prose has
 *   the host's closing keywords neutralised — the body is published to a git
 *   host, not shown in our own UI.
 *
 * Must never: invent work the facts do not support, claim the checklist is
 * complete when rows are pending, or write anything outside the marker block
 * (the fence is what a future refresh replaces).
 */
export class MrDescriptionComposer {
  /** The full body for one change request. `branchName` names a branch fact
   *  when the MR targets one (multi-target declarative templates). */
  compose(task: Task, facts: MrSummaryFacts, branchName: string | null): string {
    const sections = this.sections(task, facts, branchName);
    const inner = sections.join("\n\n");
    // The fence is budgeted, never clipped: a body that lost its closing
    // marker could not be refreshed later. Only the inner sections are
    // capped, and every section is already capped on its own.
    const overhead =
      MR_DESCRIPTION_MARKER.BEGIN.length + MR_DESCRIPTION_MARKER.END.length + 4;
    const body = capMrBlock(inner, MR_DESCRIPTION_CAP - overhead);
    return [MR_DESCRIPTION_MARKER.BEGIN, body, MR_DESCRIPTION_MARKER.END].join("\n\n");
  }

  private sections(task: Task, facts: MrSummaryFacts, branchName: string | null): string[] {
    return [
      this.taskLine(task),
      this.branchNameLine(branchName),
      this.changes(facts),
      this.checklist(facts.checklist),
      this.agentSummary(facts.agentSummary),
      this.taskLink(task),
    ].filter((section): section is string => Boolean(section));
  }

  /** The one-line "what and why", quoted so it reads as a summary of the
   *  task rather than the start of the changes list. */
  private taskLine(task: Task): string {
    const summary = task.summary.trim();
    return summary ? `> ${capMrBlock(summary, MR_TASK_SUMMARY_CAP)}` : "";
  }

  /** The change set as git itself describes it — a fenced `--stat` block. The
   *  raw patch is deliberately NOT pasted: it is noise on an MR page, and it
   *  is a secret-leak surface the diff fact already caps elsewhere. */
  private changes(facts: MrSummaryFacts): string {
    if (!facts.diffStat) return "";
    const stat = capMrBlock(stripDescriptionMarkers(facts.diffStat).trim(), MR_DIFF_STAT_CAP);
    if (!stat) return "";
    return `## ${MR_DESCRIPTION_SECTION.CHANGES}\n\n\`\`\`text\n${stat}\n\`\`\``;
  }

  /** The plan checklist as a done/pending task list — a factual account of
   *  what the build claimed, never an assertion that everything is done. */
  private checklist(items: readonly MrChecklistItem[]): string {
    if (!items.length) return "";
    const shown = items.slice(0, MR_CHECKLIST_LINES);
    const lines = shown.map((item) => `- [${item.done ? "x" : " "}] ${item.title.trim()}`);
    const omitted = items.length - shown.length;
    if (omitted > 0) lines.push(`- … and ${omitted} more step${omitted === 1 ? "" : "s"}`);
    return `## ${MR_DESCRIPTION_SECTION.CHECKLIST}\n\n${lines.join("\n")}`;
  }

  /** The anchor run's published summary, quoted. Only declarative agent flows
   *  publish markdown output; the built-in build's prose is not persisted, so
   *  this section is simply absent there. */
  private agentSummary(summary: string | null): string {
    if (!summary) return "";
    const body = neutraliseClosingKeywords(stripDescriptionMarkers(summary).trim());
    if (!body) return "";
    return `## ${MR_DESCRIPTION_SECTION.SUMMARY}\n\n${capMrBlock(body, MR_AGENT_SUMMARY_CAP)}`;
  }

  /** The task's host link — omitted entirely when the provider carried none
   *  (the old body rendered `Implements null` in that case). */
  private taskLink(task: Task): string {
    const url = task.externalUrl?.trim();
    if (!url) return "";
    return `## ${MR_DESCRIPTION_SECTION.TASK}\n\n[${task.key}](${url})`;
  }

  /** A multi-target template's MR is named by its branch fact, so two MRs
   *  opened from one flow are distinguishable at a glance. Absent for the
   *  flow-level MR (the built-in build path). */
  private branchNameLine(branchName: string | null): string {
    const name = branchName?.trim();
    return name ? `Branch: \`${name}\`` : "";
  }
}
