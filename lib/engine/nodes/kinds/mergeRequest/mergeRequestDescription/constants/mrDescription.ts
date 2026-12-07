import "server-only";

/**
 * The merge-request description vocabulary: the caps the composer enforces and
 * the marker pair that fences the engine-authored body.
 *
 * The markers exist for the REFRESH path, not decoration: a re-approve (or a
 * future `refreshDescription`) replaces exactly the block between them, so
 * anything a developer typed outside the fence survives untouched. That path
 * needs a host update call the `GitHostClient` port does not expose yet, so
 * today they only mark what the engine wrote.
 */
export const MR_DESCRIPTION_MARKER = {
  BEGIN: "<!-- devflow:summary:begin -->",
  END: "<!-- devflow:summary:end -->",
} as const;

/** The whole body's cap — well under GitLab's description limit, and small
 *  enough that the MR page stays readable. */
export const MR_DESCRIPTION_CAP = 60_000;

/** The anchor run's published markdown as quoted in the body. A run's answer
 *  can be arbitrarily long; the body quotes its head, loudly capped. */
export const MR_AGENT_SUMMARY_CAP = 4000;

/** The `git diff --stat` block. Very large change sets produce thousands of
 *  file lines — the head keeps the first files plus the totals line. */
export const MR_DIFF_STAT_CAP = 4000;

/** How many checklist rows the body lists before summarising the remainder. */
export const MR_CHECKLIST_LINES = 20;

/** The task summary quoted at the top. Provider summaries are single-line in
 *  practice; the cap is a guard against a malformed sync, not a normal cut. */
export const MR_TASK_SUMMARY_CAP = 2000;

/** The section headings, in body order. */
export const MR_DESCRIPTION_SECTION = {
  CHANGES: "Changes",
  CHECKLIST: "Checklist",
  SUMMARY: "Summary",
  TASK: "Task",
} as const;

/** The visible prefix of the truncation note a capped block ends with — the
 *  body says what it lost instead of cutting silently. */
export const MR_TRUNCATION_NOTE_PREFIX = "… [truncated to ";
