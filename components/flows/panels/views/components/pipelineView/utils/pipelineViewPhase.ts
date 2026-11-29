import {
  FLOW_STATUS,
  isTerminalFlowStatus,
} from "@/constants/flow";
import { PIPELINE_STATUS } from "@/components/flows/panels/artifacts/constants/pipelineStatus";
import {
  PIPELINE_VIEW_PHASE,
  type PipelineViewPhase,
} from "../constants/pipelineViewPhases";
import type { PipelineViewOutput } from "../types/pipelineOutput";

export function getPipelineViewPhase(
  status: string,
  output: PipelineViewOutput | null,
): PipelineViewPhase {
  if (status === FLOW_STATUS.FAILED) return PIPELINE_VIEW_PHASE.FAILED;
  if (status === FLOW_STATUS.PENDING) return PIPELINE_VIEW_PHASE.READY;
  if (isTerminalFlowStatus(status)) {
    return output !== null && output.status === PIPELINE_STATUS.SUCCESS
      ? PIPELINE_VIEW_PHASE.SUCCEEDED
      : PIPELINE_VIEW_PHASE.COMPLETED;
  }
  return PIPELINE_VIEW_PHASE.INACTIVE;
}
