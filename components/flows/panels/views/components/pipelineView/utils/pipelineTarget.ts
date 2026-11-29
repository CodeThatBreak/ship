import type { FlowData, Node } from "@/types/flow";
import type { PipelineViewOutput } from "../types/pipelineOutput";

function branchNameOf(
  value: Record<string, unknown> | null | undefined,
): string | null {
  if (!value) return null;
  const branchName = value.branchName;
  return typeof branchName === "string" && branchName.trim()
    ? branchName.trim()
    : null;
}

/** Preserve the last explicit target so a re-check cannot switch MRs. */
export function getPipelineTargetBranch(
  node: Node,
  output: PipelineViewOutput | null,
): string {
  const inputBranch = branchNameOf(node.input);
  if (inputBranch) return inputBranch;
  if (!output) return "";
  return output.branchName ?? "";
}

/** The unnamed resolver is ambiguous only when no flow MR and many branch MRs exist. */
export function requiresBranchSelection(
  flow: FlowData,
  targetBranch: string,
): boolean {
  if (targetBranch || flow.mrIid != null) return false;
  return (flow.branches ?? []).filter(
    (branch) => branch.mrIid != null || Boolean(branch.mrUrl),
  ).length > 1;
}
