type StartActionState = {
  actionPending: boolean;
  failed: boolean;
  needsInput: boolean;
  missingRequiredCount: number;
  fieldCount: number;
  approvalStart: boolean;
};

/** State-aware copy for the Start panel's centered state and editing dialog. */
export function startActionCopy({
  actionPending,
  failed,
  needsInput,
  missingRequiredCount,
  fieldCount,
  approvalStart,
}: StartActionState) {
  const heading = failed
    ? "Start failed"
    : needsInput
      ? missingRequiredCount > 0
        ? "Start values needed"
        : "Review start values"
      : approvalStart
        ? "Ready for approval"
        : "Ready to start";

  const description = failed
    ? "The start contract wasn't satisfied. Review your values and try again."
    : fieldCount === 0
      ? "No start values are declared. The next step will begin when this flow starts."
      : needsInput
        ? missingRequiredCount > 0
          ? `${missingRequiredCount} required ${missingRequiredCount === 1 ? "value is" : "values are"} needed before this flow can start.`
          : "One or more saved values don't match the start contract. Review them before starting."
        : approvalStart
          ? `${fieldCount} start ${fieldCount === 1 ? "value is" : "values are"} ready. Approve to start the flow, or edit the values first.`
          : `${fieldCount} start ${fieldCount === 1 ? "value is" : "values are"} ready. Start now, or edit the values first.`;

  const editLabel = "Edit values";
  const startLabel = actionPending
    ? "Starting…"
    : failed
      ? "Start again"
      : needsInput
        ? missingRequiredCount > 0
          ? approvalStart
            ? "Provide values & approve"
            : "Provide values & start"
          : approvalStart
            ? "Review values & approve"
            : "Review values & start"
        : approvalStart
          ? "Approve & start"
          : fieldCount > 0
            ? "Start with values"
            : "Start flow";

  return {
    heading,
    description,
    startLabel,
    editLabel,
    dialogTitle: missingRequiredCount > 0 ? "Provide start values" : "Review start values",
    dialogStartLabel: failed
      ? "Start again"
      : approvalStart
        ? "Approve & start"
        : "Start with values",
    dialogDescription: approvalStart
      ? "Review or edit the values published when you approve this start. Required values are checked before approval."
      : "Review or edit the values published when the flow starts. Required values are checked before starting.",
  };
}

export type StartActionCopy = ReturnType<typeof startActionCopy>;
