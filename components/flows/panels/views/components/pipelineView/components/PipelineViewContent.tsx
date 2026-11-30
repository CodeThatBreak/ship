"use client";

import type { PipelineConfig } from "@/modules/pipelineConfig/types";
import type { FlowData, Node } from "@/types/flow";
import type { PipelineTab } from "@/components/flows/panels/views/constants/tabs";
import type { PipelineBranchRequirement } from "../constants/pipelineBranchRequirement";
import {
  PIPELINE_VIEW_PHASE,
  type PipelineViewPhase,
} from "../constants/pipelineViewPhases";
import type { PipelineViewOutput } from "../types/pipelineOutput";
import { PipelineGateContextSummary } from "./PipelineGateContextSummary";
import { PipelineReadyState } from "./PipelineReadyState";
import { PipelineResults } from "./PipelineResults";
import { PipelineSkippedState } from "./PipelineSkippedState";

export interface PipelineViewContentProps {
  node: Node;
  flow: FlowData;
  config: PipelineConfig;
  targetBranch: string;
  phase: PipelineViewPhase;
  output: PipelineViewOutput | null;
  hasMr: boolean;
  branchRequirement: PipelineBranchRequirement;
  activeTab: PipelineTab;
  onTabChange: (tab: PipelineTab) => void;
  onOpenInput: () => void;
  pending: boolean;
}

function assertNeverPhase(phase: never): never {
  throw new Error(`Unhandled Pipeline view phase: ${String(phase)}`);
}

export function PipelineViewContent({
  node,
  flow,
  config,
  targetBranch,
  phase,
  output,
  hasMr,
  branchRequirement,
  activeTab,
  onTabChange,
  onOpenInput,
  pending,
}: PipelineViewContentProps) {
  const contextSummary = (
    <PipelineGateContextSummary
      flow={flow}
      targetBranch={targetBranch}
      output={output}
      phase={phase}
      config={config}
    />
  );

  switch (phase) {
    case PIPELINE_VIEW_PHASE.READY:
      return (
        <PipelineReadyState
          hasMr={hasMr}
          branchRequirement={branchRequirement}
          contextSummary={contextSummary}
          onOpenInput={onOpenInput}
          pending={pending}
        />
      );
    case PIPELINE_VIEW_PHASE.SKIPPED:
      return <PipelineSkippedState />;
    case PIPELINE_VIEW_PHASE.AWAITING_APPROVAL:
    case PIPELINE_VIEW_PHASE.APPROVED:
    case PIPELINE_VIEW_PHASE.SUCCEEDED:
    case PIPELINE_VIEW_PHASE.FAILED:
    case PIPELINE_VIEW_PHASE.COMPLETED:
      return (
        <PipelineResults
          node={node}
          output={output}
          contextSummary={contextSummary}
          activeTab={activeTab}
          onTabChange={onTabChange}
        />
      );
    case PIPELINE_VIEW_PHASE.INACTIVE:
    case PIPELINE_VIEW_PHASE.RUNNING:
    case PIPELINE_VIEW_PHASE.WAITING:
      return null;
    default:
      return assertNeverPhase(phase);
  }
}
