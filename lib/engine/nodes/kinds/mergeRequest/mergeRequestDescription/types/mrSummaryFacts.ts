import "server-only";

/**
 * One checklist row as the MR body renders it — the plan step's title plus
 * whether the build claimed it done. Deliberately not the `PlanStepRow`: the
 * composer is pure and must not see ids, origins or timestamps.
 */
export interface MrChecklistItem {
  title: string;
  done: boolean;
}

/**
 * Everything the MR description says beyond the task itself — collected from
 * rows that already exist when the change request is created (the build ran,
 * the checklist was applied, the diff fact was captured). Every field is
 * nullable/empty because a flow may legitimately have no plan, no checklist,
 * no diff capture and no agent summary — the composer omits what is absent
 * instead of fabricating a placeholder.
 */
export interface MrSummaryFacts {
  /** the anchor node's published `markdown` output (declarative agent flows);
   *  null for the built-in build, whose prose output is not persisted */
  agentSummary: string | null;
  /** the branch's `git diff --stat` body from a `diff` fact, or null when no
   *  capture exists */
  diffStat: string | null;
  /** the flow's checklist rows in position order (empty when no plan ran) */
  checklist: readonly MrChecklistItem[];
}
