/** The panel footer's status sentence — a guard-clause chain (the former
 *  JSX nested ternary picked by running → awaiting → pending → finished). */
export type VerifyFooterContext = {
  running: boolean;
  awaitingApproval: boolean;
  pending: boolean;
  manualStart: boolean;
  finished: boolean;
  /** title of the timeline's one active step (engine sequences strictly) */
  activeStepTitle: string | null;
};

export const footerTextOf = (ctx: VerifyFooterContext): string => {
  if (ctx.running) {
    if (ctx.activeStepTitle != null) {
      return `${ctx.activeStepTitle} running — Stop cancels the run and tears the container down.`;
    }
    return 'Stop cancels the run and tears the container down.';
  }
  if (ctx.awaitingApproval) return 'Verification is ready. Approve it to activate the next steps.';
  if (ctx.pending) {
    if (ctx.manualStart) {
      return 'Starts manually — Run verification when ready, or Deploy to inspect the app first.';
    }
    return 'Runs automatically when upstream steps finish — or Deploy to inspect the app now.';
  }
  if (ctx.finished) return 'Verification completed. Deploy previews the app without changing the verdict.';
  return '';
};
