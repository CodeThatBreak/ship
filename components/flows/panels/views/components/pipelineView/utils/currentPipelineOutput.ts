import { FLOW_STATUS } from "@/constants/flow";
import { PIPELINE_STATUS } from "@/components/flows/panels/artifacts/constants/pipelineStatus";
import type { PipelineViewOutput } from "../types/pipelineOutput";

/** Node output is the last published result, not proof of the current episode. */
export function getCurrentPipelineOutput(
  status: string,
  output: PipelineViewOutput | null,
): PipelineViewOutput | null {
  if (status === FLOW_STATUS.RUNNING || status === FLOW_STATUS.PENDING) return null;
  if (
    status === FLOW_STATUS.FAILED
    && output !== null
    && output.status === PIPELINE_STATUS.SUCCESS
  ) {
    return null;
  }
  return output;
}
