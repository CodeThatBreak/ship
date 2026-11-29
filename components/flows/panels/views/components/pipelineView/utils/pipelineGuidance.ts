import { PIPELINE_STATUS } from "@/components/flows/panels/artifacts/constants/pipelineStatus";
import type { PipelineViewOutput } from "../types/pipelineOutput";

const NO_MR_GUIDANCE =
  "No merge request yet. Enter a branch with an open MR to attach this gate.";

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
      : "The gate failed before recording a pipeline result. Retry the step or check the activity feed.";
  }

  const pipelineLabel = `Pipeline #${output.pipelineId ?? "—"}`;
  if (done && output.status === PIPELINE_STATUS.SUCCESS) {
    return "Re-check after new commits, or watch another branch with an open MR.";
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
    return `${pipelineLabel} did not finish before the gate timeout. Check again after addressing the delay.`;
  }
  if (output.status === PIPELINE_STATUS.FAILED) {
    return `${pipelineLabel} failed. Retrigger it, or check again after addressing the failure.`;
  }
  return hasMr
    ? "Run the pipeline gate to check CI and apply the configured fix policy."
    : NO_MR_GUIDANCE;
}
