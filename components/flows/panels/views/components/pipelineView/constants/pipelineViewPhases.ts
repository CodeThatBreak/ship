import type { PanelContentVariant } from "@/components/flows/panels/components/shell/PanelShell";

/** One phase key drives the pipeline body layout and available actions. */
export const PIPELINE_VIEW_PHASE = {
  READY: "ready",
  INACTIVE: "inactive",
  SUCCEEDED: "succeeded",
  FAILED: "failed",
  COMPLETED: "completed",
} as const;

export type PipelineViewPhase =
  (typeof PIPELINE_VIEW_PHASE)[keyof typeof PIPELINE_VIEW_PHASE];

export const PIPELINE_VIEW_CONTENT_VARIANT: Record<
  PipelineViewPhase,
  PanelContentVariant
> = {
  [PIPELINE_VIEW_PHASE.READY]: "centered",
  [PIPELINE_VIEW_PHASE.INACTIVE]: "default",
  [PIPELINE_VIEW_PHASE.SUCCEEDED]: "fullBleed",
  [PIPELINE_VIEW_PHASE.FAILED]: "fullBleed",
  [PIPELINE_VIEW_PHASE.COMPLETED]: "fullBleed",
};
