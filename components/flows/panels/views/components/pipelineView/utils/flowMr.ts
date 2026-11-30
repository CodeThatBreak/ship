import type { FlowData } from "@/types/flow";

/** Only a positive MR iid is a resolvable target; URL/branch metadata is not. */
export function hasUsableMrIid(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value > 0;
}

/** Distinct branch MRs the unnamed resolver can choose between. */
export function knownBranchMrIids(flow: FlowData): number[] {
  const iids = (flow.branches ?? [])
    .map((branch) => branch.mrIid)
    .filter(hasUsableMrIid);
  return [...new Set(iids)];
}

/** A flow has a usable default only when an MR iid establishes one. */
export function hasFlowMr(flow: FlowData): boolean {
  return hasUsableMrIid(flow.mrIid) || knownBranchMrIids(flow).length > 0;
}
