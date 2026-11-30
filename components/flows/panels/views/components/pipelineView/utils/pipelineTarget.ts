import type { FlowData, Node } from "@/types/flow";
import {
  PIPELINE_BRANCH_REQUIREMENT,
  type PipelineBranchRequirement,
} from "../constants/pipelineBranchRequirement";
import type { PipelineViewOutput } from "../types/pipelineOutput";
import { hasUsableMrIid, knownBranchMrIids } from "./flowMr";

function branchNameOf(
  value: Record<string, unknown> | null | undefined,
): string | null {
  if (!value) return null;
  const branchName = value.branchName;
  return typeof branchName === "string" && branchName.trim()
    ? branchName.trim()
    : null;
}

/** Preserve the last explicit target so a re-run cannot switch MRs. */
export function getPipelineTargetBranch(
  node: Node,
  output: PipelineViewOutput | null,
): string {
  const inputBranch = branchNameOf(node.input);
  if (inputBranch) return inputBranch;
  if (!output) return "";
  return typeof output.branchName === "string" ? output.branchName : "";
}

/** An unnamed target needs exactly one known MR, whether default or branch-scoped. */
export function getPipelineBranchRequirement(
  flow: FlowData,
  targetBranch: string,
): PipelineBranchRequirement {
  if (targetBranch.trim() || hasUsableMrIid(flow.mrIid)) {
    return PIPELINE_BRANCH_REQUIREMENT.OPTIONAL;
  }
  const knownMrCount = knownBranchMrIids(flow).length;
  if (knownMrCount === 0) return PIPELINE_BRANCH_REQUIREMENT.REQUIRED;
  if (knownMrCount === 1) return PIPELINE_BRANCH_REQUIREMENT.OPTIONAL;
  return PIPELINE_BRANCH_REQUIREMENT.AMBIGUOUS;
}

export function requiresBranchSelection(
  flow: FlowData,
  targetBranch: string,
): boolean {
  return getPipelineBranchRequirement(flow, targetBranch)
    !== PIPELINE_BRANCH_REQUIREMENT.OPTIONAL;
}
