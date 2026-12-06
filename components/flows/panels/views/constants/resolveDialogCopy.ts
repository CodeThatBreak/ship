/** The resolve panel's run-input dialog copy (the shared BranchInputDialog's strings). */
export const RESOLVE_DIALOG_COPY = {
  title: 'Resolve open comments',
  description:
    'Fix every open MR comment with an agent, then close the discussions. Optionally target a branch with an open MR — the flow adopts it.',
  submit: 'Resolve comments',
  submitting: 'Resolving…',
  branchAriaLabel: 'Branch with an open MR',
  branchPlaceholder: 'Branch with an open MR (optional)',
  errorTitle: 'Unable to resolve the comments',
} as const;
