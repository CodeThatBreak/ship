/** The review panel's run-input dialog copy (the shared BranchInputDialog's strings). */
export const REVIEW_DIALOG_COPY = {
  title: "Run AI review",
  description:
    "The agent reads the merge request diff and posts its findings as MR comments. Optionally target a branch with an open MR — the flow adopts it.",
  submit: "Run AI review",
  submitting: "Reviewing…",
  branchAriaLabel: "Branch with an open MR",
  branchPlaceholder: "Branch with an open MR (optional)",
  errorTitle: "Unable to run the review",
} as const;
