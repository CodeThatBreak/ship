import type { Node } from "@/types/flow";
import type {
  PipelineInputFormError,
  PipelineInputValues,
} from "../types/pipelineInput";

function stringValue(value: unknown): string {
  return typeof value === "string" ? value : "";
}

export function initialPipelineInputValues(
  node: Node,
  targetBranch: string,
): PipelineInputValues {
  const guidance = node.input && node.input.guidance;
  return {
    branch: targetBranch,
    guidance: stringValue(guidance),
  };
}

export function validatePipelineInput(
  values: PipelineInputValues,
  needsBranchSelection: boolean,
): { ok: true; values: PipelineInputValues } | { ok: false; error: PipelineInputFormError } {
  if (needsBranchSelection && !values.branch.trim()) {
    return {
      ok: false,
      error: {
        field: "branch",
        message: "Choose a branch because this flow has multiple merge requests.",
      },
    };
  }
  return { ok: true, values };
}
