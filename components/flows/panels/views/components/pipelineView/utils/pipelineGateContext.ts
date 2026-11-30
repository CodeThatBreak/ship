import type { PipelineConfig } from "@/modules/pipelineConfig/types";
import type { BranchRow, FlowData } from "@/types/flow";
import {
  PIPELINE_VIEW_PHASE,
  type PipelineViewPhase,
} from "../constants/pipelineViewPhases";
import type { PipelineViewOutput } from "../types/pipelineOutput";
import { hasUsableMrIid, knownBranchMrIids } from "./flowMr";

function onlyKnownBranchMr(flow: FlowData): BranchRow | null {
  const iids = knownBranchMrIids(flow);
  if (iids.length !== 1) return null;
  const iid = iids[0];
  if (iid === undefined) return null;
  const branch = (flow.branches ?? []).find((candidate) => candidate.mrIid === iid);
  if (!branch) return null;
  return branch;
}

function targetMrIid(flow: FlowData, targetBranch: string): number | null {
  const branches = flow.branches ?? [];
  if (targetBranch) {
    const matchingBranch = branches.find((branch) => branch.name === targetBranch);
    if (matchingBranch && hasUsableMrIid(matchingBranch.mrIid)) {
      return matchingBranch.mrIid;
    }
    if (flow.mrBranch === targetBranch && hasUsableMrIid(flow.mrIid)) {
      return flow.mrIid;
    }
    return null;
  }
  if (hasUsableMrIid(flow.mrIid)) return flow.mrIid;
  const branchMr = onlyKnownBranchMr(flow);
  if (branchMr === null || !hasUsableMrIid(branchMr.mrIid)) return null;
  return branchMr.mrIid;
}

function targetBranchName(flow: FlowData, explicitBranch: string): string {
  if (explicitBranch) return explicitBranch;
  if (hasUsableMrIid(flow.mrIid)) {
    return typeof flow.mrBranch === "string" ? flow.mrBranch.trim() : "";
  }
  const branchMr = onlyKnownBranchMr(flow);
  return branchMr === null ? "" : branchMr.name.trim();
}

export function getPipelineGateContext({
  flow,
  targetBranch,
  output,
  phase,
  config,
}: {
  flow: FlowData;
  targetBranch: string;
  output: PipelineViewOutput | null;
  phase: PipelineViewPhase;
  config: PipelineConfig;
}) {
  const mrIid = targetMrIid(flow, targetBranch);
  let pipeline = "Not recorded";
  if (output === null && phase === PIPELINE_VIEW_PHASE.READY) {
    pipeline = "Not started";
  } else if (output !== null) {
    pipeline = output.pipelineId === null
      ? output.status
      : `#${output.pipelineId} · ${output.status}`;
  }
  const fixPolicy = config.max_fix_attempts === 0
    ? "Record only · no fixes"
    : `Up to ${config.max_fix_attempts} ${config.max_fix_attempts === 1 ? "fix agent" : "fix agents"}`;

  return {
    branch: targetBranchName(flow, targetBranch) || "Not recorded",
    mr: mrIid === null ? "Not recorded" : `!${mrIid}`,
    pipeline,
    fixPolicy,
    timeout: `${config.gate_timeout_min} min`,
  };
}
