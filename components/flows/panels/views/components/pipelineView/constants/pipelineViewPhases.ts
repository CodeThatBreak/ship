import type { PanelContentVariant } from "@/components/flows/panels/components/shell/PanelShell";

/** One phase key drives the pipeline body layout and available actions. */
export const PIPELINE_VIEW_PHASE = {
  READY: "ready",
  INACTIVE: "inactive",
  RUNNING: "running",
  WAITING: "waiting",
  AWAITING_APPROVAL: "awaiting_approval",
  APPROVED: "approved",
  SKIPPED: "skipped",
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
  [PIPELINE_VIEW_PHASE.RUNNING]: "default",
  [PIPELINE_VIEW_PHASE.WAITING]: "default",
  [PIPELINE_VIEW_PHASE.AWAITING_APPROVAL]: "fullBleed",
  [PIPELINE_VIEW_PHASE.APPROVED]: "fullBleed",
  [PIPELINE_VIEW_PHASE.SKIPPED]: "centered",
  [PIPELINE_VIEW_PHASE.SUCCEEDED]: "fullBleed",
  [PIPELINE_VIEW_PHASE.FAILED]: "fullBleed",
  [PIPELINE_VIEW_PHASE.COMPLETED]: "fullBleed",
};
