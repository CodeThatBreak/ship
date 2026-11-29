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
  if (status === FLOW_STATUS.PENDING) {
    const canStartManually =
      triggerType === NODE_TRIGGER_TYPE.MANUAL ||
      triggerType === NODE_TRIGGER_TYPE.APPROVAL;
    return canStartManually ? START_VIEW_PHASE.AWAITING : START_VIEW_PHASE.INACTIVE;
  }
  if (isTerminalFlowStatus(status)) {
    return hasPublishedValues ? START_VIEW_PHASE.PUBLISHED : START_VIEW_PHASE.COMPLETED;
  }
  return START_VIEW_PHASE.INACTIVE;
}
