import { describe, expect, it } from "vitest";
import { FLOW_STATUS } from "@/constants/flow";
import type { FlowData, Node } from "@/types/flow";
import {
  PIPELINE_VIEW_PHASE,
} from "@/components/flows/panels/views/components/pipelineView/constants/pipelineViewPhases";
import { canRetriggerPipeline } from "@/components/flows/panels/views/components/pipelineView/utils/canRetriggerPipeline";
import { getCurrentPipelineOutput } from "@/components/flows/panels/views/components/pipelineView/utils/currentPipelineOutput";
import { hasFlowMr } from "@/components/flows/panels/views/components/pipelineView/utils/flowMr";
import { getPipelineGuidance } from "@/components/flows/panels/views/components/pipelineView/utils/pipelineGuidance";
import { parsePipelineOutput } from "@/components/flows/panels/views/components/pipelineView/utils/pipelineOutput";
import {
  getPipelineTargetBranch,
  requiresBranchSelection,
} from "@/components/flows/panels/views/components/pipelineView/utils/pipelineTarget";
import { getPipelineViewPhase } from "@/components/flows/panels/views/components/pipelineView/utils/pipelineViewPhase";

const output = {
  pipelineId: 7,
  status: "failed",
  fixes: 2,
  branchName: "feature/external",
  timedOut: true,
  watchOnly: true,
  mrState: "merged",
};

const node: Node = {
  id: "node-pipeline",
  nodeKey: "ci",
  type: "pipeline",
  status: FLOW_STATUS.PENDING,
  input: { branchName: " feature/input " },
  output,
  artifacts: [],
};

const flow: FlowData = {
  id: "flow-pipeline",
  name: "Pipeline",
  status: FLOW_STATUS.ACTIVE,
  branches: [],
  task: {
    key: "DEV-1",
    summary: "Pipeline",
    status: "open",
    issueType: "task",
    priority: "medium",
    prdText: "",
    figmaUrls: [],
    externalUrl: "",
  },
  nodes: [node],
};

describe("pipeline view model", () => {
  it("parses the complete current output contract and rejects malformed output", () => {
    expect(parsePipelineOutput(output)).toEqual(output);
    expect(parsePipelineOutput(null)).toBeNull();
    expect(() => parsePipelineOutput({ status: "failed" })).toThrow();
    expect(() => parsePipelineOutput({ ...output, fixes: -1 })).toThrow();
  });

  it("separates last output from the current episode", () => {
    const green = { pipelineId: 7, status: "success", fixes: 0 };
    expect(getCurrentPipelineOutput(FLOW_STATUS.RUNNING, green)).toBeNull();
    expect(getCurrentPipelineOutput(FLOW_STATUS.FAILED, green)).toBeNull();
    expect(getCurrentPipelineOutput(FLOW_STATUS.FAILED, output)).toEqual(output);
  });

  it("derives one phase from node status and honest CI status", () => {
    expect(getPipelineViewPhase(FLOW_STATUS.PENDING, null)).toBe(PIPELINE_VIEW_PHASE.READY);
    expect(getPipelineViewPhase(FLOW_STATUS.RUNNING, output)).toBe(PIPELINE_VIEW_PHASE.INACTIVE);
    expect(getPipelineViewPhase(FLOW_STATUS.FAILED, output)).toBe(PIPELINE_VIEW_PHASE.FAILED);
    expect(getPipelineViewPhase(FLOW_STATUS.DONE, { ...output, status: "success" })).toBe(PIPELINE_VIEW_PHASE.SUCCEEDED);
    expect(getPipelineViewPhase(FLOW_STATUS.DONE, output)).toBe(PIPELINE_VIEW_PHASE.COMPLETED);
  });

  it("offers retrigger only for a failed pipeline on a failed gate", () => {
    expect(canRetriggerPipeline(PIPELINE_VIEW_PHASE.FAILED, output)).toBe(true);
    expect(canRetriggerPipeline(PIPELINE_VIEW_PHASE.FAILED, { ...output, status: "canceled" })).toBe(false);
    expect(canRetriggerPipeline(PIPELINE_VIEW_PHASE.FAILED, { ...output, pipelineId: null })).toBe(false);
    expect(canRetriggerPipeline(PIPELINE_VIEW_PHASE.SUCCEEDED, output)).toBe(false);
  });

  it("preserves the input target before the last output target", () => {
    expect(getPipelineTargetBranch(node, parsePipelineOutput(output))).toBe("feature/input");
    expect(getPipelineTargetBranch({ ...node, input: null }, parsePipelineOutput(output))).toBe("feature/external");
    expect(getPipelineTargetBranch({ ...node, input: null }, null)).toBe("");
  });

  it("requires branch selection only for an ambiguous unnamed fallback", () => {
    const branches = [
      { id: "1", flowId: flow.id, name: "one", status: "done", mrIid: 2, order: 0 },
      { id: "2", flowId: flow.id, name: "two", status: "done", mrIid: 3, order: 1 },
    ];
    expect(requiresBranchSelection({ ...flow, branches }, "")).toBe(true);
    expect(requiresBranchSelection({ ...flow, branches }, "two")).toBe(false);
    expect(requiresBranchSelection({ ...flow, mrIid: 1, branches }, "")).toBe(false);
  });

  it("recognizes an MR iid without a URL", () => {
    expect(hasFlowMr({ ...flow, mrIid: 1, mrUrl: undefined })).toBe(true);
    expect(hasFlowMr({ ...flow, mrIid: undefined, mrUrl: undefined })).toBe(false);
  });

  it("explains timeout, MR release, watch mode, and green results", () => {
    expect(getPipelineGuidance({ done: true, hasMr: true, output: parsePipelineOutput(output) }))
      .toBe("Pipeline #7 failed — the MR merged, so the gate continued.");
    expect(getPipelineGuidance({
      done: true,
      hasMr: true,
      output: { pipelineId: null, status: "unknown", fixes: 0, watchOnly: true, timedOut: true },
    })).toContain("did not finish before the timeout");
    expect(getPipelineGuidance({
      done: true,
      hasMr: true,
      output: { pipelineId: 7, status: "success", fixes: 2 },
    })).toBe("Re-check after new commits, or watch another branch with an open MR.");
  });
});
