import "server-only";

/**
 * D1 (review-standalone-flows.md): the MR-state gate's refusal copy — a
 * merged/closed MR publishes a terminal `done` with zero agent spend, the
 * resolve F-R13 pair (`kinds/resolve/utils/finishNotes.ts`) worded for
 * review; the event names the MR iid.
 */
export const mrStateGateEvent = (mrIid: number): string =>
  `MR !${mrIid} is merged/closed — nothing to review`;

export const MR_STATE_GATE_REPLY = "The MR is merged/closed — nothing to review.";
