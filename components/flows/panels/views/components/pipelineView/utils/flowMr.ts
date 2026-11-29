import type { FlowData } from "@/types/flow";

/** A flow can carry its MR directly or through an adopted branch fact. */
export function hasFlowMr(flow: FlowData): boolean {
  if (flow.mrIid != null || flow.mrUrl || flow.mrBranch) return true;
  return (flow.branches ?? []).some(
    (branch) => branch.mrIid != null || Boolean(branch.mrUrl),
  );
}
