/** The build run-input dialog's own copy (§2.7) — no dialog strings in JSX. */
export const BUILD_DIALOG_COPY = {
  title: 'Start build',
  description:
    'The build agent implements the plan below on one branch; the optional branch fact name selects an existing branch.',
  submit: 'Start build',
  submitting: 'Starting…',
  cancel: 'Cancel',
  errorTitle: 'Unable to start the build',
} as const;
