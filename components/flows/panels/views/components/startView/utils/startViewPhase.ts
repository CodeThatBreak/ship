import { FLOW_STATUS, isTerminalFlowStatus } from "@/constants/flow";
import { START_VIEW_PHASE } from "../constants/startViewPhases";
import type { StartViewPhase } from "../constants/startViewPhases";

/** The Start view's phase from the node's run status — one status key, not boolean flags. */
export function getStartViewPhase(status: string, hasPublishedValues: boolean): StartViewPhase {
  if (status === FLOW_STATUS.FAILED) return START_VIEW_PHASE.FAILED;
  if (status === FLOW_STATUS.PENDING) return START_VIEW_PHASE.AWAITING;
  if (isTerminalFlowStatus(status)) {
    return hasPublishedValues ? START_VIEW_PHASE.PUBLISHED : START_VIEW_PHASE.COMPLETED;
  }
  return START_VIEW_PHASE.INACTIVE;
}
