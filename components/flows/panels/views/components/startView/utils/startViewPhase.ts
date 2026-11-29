import {
  FLOW_STATUS,
  NODE_TRIGGER_TYPE,
  isTerminalFlowStatus,
} from "@/constants/flow";
import { START_VIEW_PHASE } from "../constants/startViewPhases";
import type { StartViewPhase } from "../constants/startViewPhases";

/** The Start view's phase from status plus the trigger's manual-start authority. */
export function getStartViewPhase(
  status: string,
  hasPublishedValues: boolean,
  triggerType?: string,
): StartViewPhase {
  if (status === FLOW_STATUS.FAILED) return START_VIEW_PHASE.FAILED;
  if (status === FLOW_STATUS.AWAITING_APPROVAL) {
    // the Start ran and published its values — they now hold for the generic
    // approval gate (after-Start hold, node-trigger-approval-split plan §5)
    return START_VIEW_PHASE.AWAITING_APPROVAL;
  }
  if (status === FLOW_STATUS.PENDING) {
    // only a manual start waits for the user's click; an auto start (with or
    // without the approval gate) runs on its own — pending labels depend only
    // on Manual vs Auto
    return triggerType === NODE_TRIGGER_TYPE.MANUAL
      ? START_VIEW_PHASE.AWAITING
      : START_VIEW_PHASE.INACTIVE;
  }
  if (isTerminalFlowStatus(status)) {
    return hasPublishedValues ? START_VIEW_PHASE.PUBLISHED : START_VIEW_PHASE.COMPLETED;
  }
  return START_VIEW_PHASE.INACTIVE;
}
