import { PIPELINE_STATUS } from "@/components/flows/panels/artifacts/constants/pipelineStatus";
import { PIPELINE_WATCH_MODE_LABEL } from "@/modules/pipelineConfig/constants/pipelineConfig";
import type { PipelineViewOutput } from "../types/pipelineOutput";

const NO_MR_GUIDANCE =
  "No default merge request is available. Enter a branch with an open MR to attach this gate.";

/** Guidance for a gate whose output carries no pipeline id: the MR-state
 *  release or a watch-mode deadline fired before the gate observed any
 *  pipeline (`pipelineId: null`, status "unknown") — "Pipeline #—" and the
 *  raw "unknown" are noise, so each branch states the absence honestly. */
function noPipelineGuidance({
  done,
  output,
}: {
  done: boolean;
  output: PipelineViewOutput;
}): string {
  if (done && output.mrState) {
    return `The MR ${output.mrState} before any pipeline was observed — the gate continued without a CI result.`;
  }
  if (done && output.watchOnly && output.timedOut) {
    return `No pipeline was observed before the timeout — ${PIPELINE_WATCH_MODE_LABEL} recorded the gate and continued.`;
  }
  if (done && output.watchOnly) {
    return `No pipeline was observed — ${PIPELINE_WATCH_MODE_LABEL} continued without a CI result.`;
  }
  if (done) {
    return "No pipeline was observed — the gate ended without a CI result.";
  }
  if (output.timedOut) {
    return "No pipeline was observed before the timeout. Re-run the gate after addressing the delay.";
  }
  return "No pipeline was observed. Re-run the gate to attach a pipeline.";
}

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

  if (output.pipelineId === null) {
    return noPipelineGuidance({ done, output });
  }

  const pipelineLabel = `Pipeline #${output.pipelineId}`;
  if (done && output.status === PIPELINE_STATUS.SUCCESS) {
    return "Re-run after new commits, or run the gate on another branch with an open MR.";
  }
  if (done && output.mrState) {
    return `${pipelineLabel} ${output.status} — the MR ${output.mrState}, so the gate continued.`;
  }
  if (done && output.watchOnly && output.timedOut) {
    return `${pipelineLabel} did not finish before the timeout — ${PIPELINE_WATCH_MODE_LABEL} recorded the status and continued.`;
  }
  if (done && output.watchOnly) {
    return `${pipelineLabel} ${output.status} — ${PIPELINE_WATCH_MODE_LABEL} recorded the status and continued.`;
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
