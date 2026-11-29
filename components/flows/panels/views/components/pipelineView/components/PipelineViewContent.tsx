"use client";

import type { Node } from "@/types/flow";
import type { PipelineTab } from "@/components/flows/panels/views/constants/tabs";
import {
  PIPELINE_VIEW_PHASE,
  type PipelineViewPhase,
} from "../constants/pipelineViewPhases";
import type { PipelineViewOutput } from "../types/pipelineOutput";
import { PipelineReadyState } from "./PipelineReadyState";
import { PipelineResults } from "./PipelineResults";

export interface PipelineViewContentProps {
  node: Node;
  phase: PipelineViewPhase;
  output: PipelineViewOutput | null;
  hasMr: boolean;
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
  hasMr,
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
          onOpenInput={onOpenInput}
          pending={pending}
        />
      );
    case PIPELINE_VIEW_PHASE.INACTIVE:
      return null;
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
    default:
      return assertNeverPhase(phase);
  }
}
