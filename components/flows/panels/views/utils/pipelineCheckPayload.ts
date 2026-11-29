import type { ActionPayload } from "../../context";
import type { PipelineInputValues } from "../components/pipelineView/types/pipelineInput";

/** The `pipeline` action payload from the run-input modal. */
export const pipelineCheckPayload = (
  model: string,
  values: PipelineInputValues,
): ActionPayload => ({
  model: model || undefined,
  branch: values.branch.trim() || undefined,
  guidance: values.guidance.trim() || undefined,
});
