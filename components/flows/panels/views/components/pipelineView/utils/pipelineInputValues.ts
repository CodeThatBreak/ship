import type { Node } from "@/types/flow";
import {
  PIPELINE_BRANCH_REQUIREMENT,
  type PipelineBranchRequirement,
} from "../constants/pipelineBranchRequirement";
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
  requirement: PipelineBranchRequirement,
): { ok: true; values: PipelineInputValues } | { ok: false; error: PipelineInputFormError } {
  if (values.branch.trim() || requirement === PIPELINE_BRANCH_REQUIREMENT.OPTIONAL) {
    return { ok: true, values };
  }
  return {
    ok: false,
    error: {
      field: "branch",
      message: requirement === PIPELINE_BRANCH_REQUIREMENT.AMBIGUOUS
        ? "Choose a branch because this flow has multiple merge requests."
        : "Enter a branch with an open MR because no default merge request is available.",
    },
  };
}
