import { PIPELINE_STATUS } from "@/components/flows/panels/artifacts/constants/pipelineStatus";
import type { PipelineViewOutput } from "../types/pipelineOutput";

const NO_MR_GUIDANCE =
  "No default merge request is available. Enter a branch with an open MR to attach this gate.";

export function getPipelineGuidance({
  done,
  hasMr,
  output,
}: {
  done: boolean;
  hasMr: boolean;
  output: PipelineViewOutput | null;
}): string {
  if (!output) {
    return done
      ? "The gate completed without recording a pipeline result."
      : "The gate failed before recording a pipeline result. Replay its last input or review the activity feed.";
  }

  const pipelineLabel = output.pipelineId === null
    ? "Pipeline #—"
    : `Pipeline #${output.pipelineId}`;
  if (done && output.status === PIPELINE_STATUS.SUCCESS) {
    return "Re-run after new commits, or run the gate on another branch with an open MR.";
  }
  if (done && output.mrState) {
    return `${pipelineLabel} ${output.status} — the MR ${output.mrState}, so the gate continued.`;
  }
  if (done && output.watchOnly && output.timedOut) {
    return `${pipelineLabel} did not finish before the timeout — watch-only mode recorded the status and continued.`;
  }
  if (done && output.watchOnly) {
    return `${pipelineLabel} ${output.status} — watch-only mode recorded the status and continued.`;
  }
  if (done) {
    return `${pipelineLabel} ended with status ${output.status}.`;
  }
  if (output.timedOut) {
    return `${pipelineLabel} did not finish before the gate timeout. Re-run after addressing the delay.`;
  }
  if (output.status === PIPELINE_STATUS.FAILED) {
    return `${pipelineLabel} failed. Retry that pipeline, or re-run the gate after addressing the failure.`;
  }
  return hasMr
    ? "Run the CI gate to evaluate CI and apply the configured fix policy."
    : NO_MR_GUIDANCE;
}
