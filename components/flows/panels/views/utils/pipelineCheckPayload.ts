import type { ActionPayload } from "../../context";
import type { PipelineInputValues } from "../components/pipelineView/types/pipelineInput";

/** The `pipeline` action payload from the run-input modal. */
export const pipelineCheckPayload = (
  nodeKey: string,
  model: string,
  values: PipelineInputValues,
): ActionPayload => ({
  nodeKey,
  model: model || undefined,
  branch: values.branch.trim() || undefined,
  guidance: values.guidance.trim() || undefined,
});
