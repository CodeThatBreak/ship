import { PIPELINE_WATCH_MODE_LABEL } from "@/modules/pipelineConfig/constants/pipelineConfig";
import { isPipelineWatchMode } from "@/modules/pipelineConfig/pipelineMode";
import type { PipelineConfig } from "@/modules/pipelineConfig/types";

/** Concrete side effects shown before the user starts a consequential gate run. */
export function getPipelineRunConsequences(config: PipelineConfig): string[] {
  const consequences = [
    config.auto_trigger_pipeline
      ? "May create and start a pipeline when the merge request has none."
      : "Uses an existing pipeline; a missing pipeline is not started.",
    config.play_manual_jobs
      ? "May play manual CI jobs."
      : "Leaves manual CI jobs untouched.",
  ];
  if (isPipelineWatchMode(config)) {
    consequences.push(
      `${PIPELINE_WATCH_MODE_LABEL} records the CI result and continues; no fix agents will push commits.`,
    );
    return consequences;
  }
  const agentLabel = config.max_fix_attempts === 1 ? "fix agent" : "fix agents";
  consequences.push(
    `Up to ${config.max_fix_attempts} ${agentLabel} may push commits to the target branch.`,
  );
  return consequences;
}
