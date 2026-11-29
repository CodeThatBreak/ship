import type { PanelContentVariant } from "@/components/flows/panels/components/shell/PanelShell";

/**
 * The Start view's closed phase vocabulary (§2.7): the single status key the
 * Start panel's body and content variant branch on — instead of a
 * pending/failed/done boolean set. `INACTIVE` covers the run statuses the
 * PanelShell renders itself (running spinner, wait banner); the body renders
 * nothing for them.
 */
export const START_VIEW_PHASE = {
  /** manual/approval pending — ready to start or needs input; the mode-aware CTA state */
  AWAITING: "awaiting",
  /** the Start ran and its published values hold for the generic approval
   *  gate — the values list plus an Approve action (plan §6.5) */
  AWAITING_APPROVAL: "awaitingApproval",
  /** the previous start failed — the retry state */
  FAILED: "failed",
  /** terminal with published values — the variables list */
  PUBLISHED: "published",
  /** terminal with nothing published — the terminal success state */
  COMPLETED: "completed",
  /** auto/debounced pending, running / waiting / skipped — no Start CTA */
  INACTIVE: "inactive",
} as const;

export type StartViewPhase = (typeof START_VIEW_PHASE)[keyof typeof START_VIEW_PHASE];

/** Body layout per phase — the one contentVariant lookup the Start view uses. */
export const START_VIEW_CONTENT_VARIANT: Record<StartViewPhase, PanelContentVariant> = {
  [START_VIEW_PHASE.AWAITING]: "centered",
  [START_VIEW_PHASE.AWAITING_APPROVAL]: "default",
  [START_VIEW_PHASE.FAILED]: "centered",
  [START_VIEW_PHASE.PUBLISHED]: "default",
  [START_VIEW_PHASE.COMPLETED]: "centered",
  [START_VIEW_PHASE.INACTIVE]: "default",
};
