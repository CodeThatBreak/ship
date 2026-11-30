/** Why the run dialog may or may not accept an unnamed MR fallback. */
export const PIPELINE_BRANCH_REQUIREMENT = {
  OPTIONAL: "optional",
  REQUIRED: "required",
  AMBIGUOUS: "ambiguous",
} as const;

export type PipelineBranchRequirement =
  (typeof PIPELINE_BRANCH_REQUIREMENT)[keyof typeof PIPELINE_BRANCH_REQUIREMENT];
