"use client";

import type { Node } from "@/types/flow";
import type { PipelineTab } from "@/components/flows/panels/views/constants/tabs";
import type { PipelineBranchRequirement } from "../constants/pipelineBranchRequirement";
import {
  PIPELINE_VIEW_PHASE,
  type PipelineViewPhase,
} from "../constants/pipelineViewPhases";
import type { PipelineViewOutput } from "../types/pipelineOutput";
import { PipelineReadyState } from "./PipelineReadyState";
import { PipelineResults } from "./PipelineResults";
import { PipelineSkippedState } from "./PipelineSkippedState";

export interface PipelineViewContentProps {
  node: Node;
  phase: PipelineViewPhase;
  output: PipelineViewOutput | null;
  /** the last published result, before `getCurrentPipelineOutput` hides it
   *  for the running/waiting episode — rendered below, labeled as the
   *  previous run */
  previousOutput: PipelineViewOutput | null;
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
  phase,
  output,
  previousOutput,
  hasMr,
  branchRequirement,
  activeTab,
  onTabChange,
  onOpenInput,
  pending,
}: PipelineViewContentProps) {
  switch (phase) {
    case PIPELINE_VIEW_PHASE.READY:
      return (
        <PipelineReadyState
          hasMr={hasMr}
          branchRequirement={branchRequirement}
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
          activeTab={activeTab}
          onTabChange={onTabChange}
        />
      );
    case PIPELINE_VIEW_PHASE.RUNNING:
    case PIPELINE_VIEW_PHASE.WAITING:
      // the running/waiting state lives in the shell above; the last
      // published result stays visible as context, labeled as the previous
      // run so it is never read as the current episode's result
      return previousOutput === null ? null : (
        <PipelineResults
          node={node}
          output={previousOutput}
          previousRun
          activeTab={activeTab}
          onTabChange={onTabChange}
        />
      );
    case PIPELINE_VIEW_PHASE.INACTIVE:
      return null;
    default:
      return assertNeverPhase(phase);
  }
}
