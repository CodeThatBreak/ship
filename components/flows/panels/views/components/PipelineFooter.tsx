"use client";

import { Eye } from "lucide-react";
import { FLOW_ACTION } from "@/constants/flow";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { PIPELINE_STATUS } from "../../artifacts/constants/pipelineStatus";
import type { ActionPayload } from "../../context";
import { pipelineCheckPayload } from "../utils/pipelineCheckPayload";

/** The no-MR guidance names the external-branch lever (H1) beside the
 *  build-approval path — the input + button stay available either way. */
const NO_MR_GUIDANCE =
  "No MR yet — type a branch with an open MR to watch it, or approve the build to create one (the gate also runs automatically once the MR exists).";

/**
 * The CI-gate panel's footer (extracted from `PipelineView`): the one-line
 * guidance copy, the optional branch entry point (mirrors the resolve
 * panel's delivered input — an empty input resolves through the fallback
 * chain exactly as before), and the check / retrigger affordances.
 * Presentational (AGENTS §2.2): primitives and callbacks in, JSX out — the
 * container owns the branch state.
 */
export interface PipelineFooterProps {
  /** the node sits at its done terminal — "Re-check pipeline" when no branch is named */
  done: boolean;
  /** the flow has an MR (or an adopted branch fact) — picks the idle guidance line */
  hasMr: boolean;
  /** the watched pipeline's recorded status — the green line keys off
   *  `success`, never the node's terminal (H2: a watch-only or MR-released
   *  gate ends `done` without green CI) */
  status?: string;
  /** the last pipeline the gate watched — null when none was ever seen */
  pipelineId: number | null;
  /** fix runs the gate spent on the watched pipeline */
  fixes: number;
  /** the output recorded a watch-mode terminal (`max_fix_attempts: 0`) */
  watchOnly: boolean;
  /** the G4 release — the MR merged/closed mid-wait */
  mrState?: string;
  /** the branch input's value — the container's local state */
  branch: string;
  onBranchChange: (branch: string) => void;
  /** the panel's action dispatcher (the context's `action`) */
  action: (a: string, b?: ActionPayload) => void;
  /** the composed model override consumed by the run-start payload */
  model: string;
  /** the pipeline action is in flight — the shell surfaces pending/error */
  pending: boolean;
  /** the failed gate's retrigger affordance — omitted when not offered */
  onRetrigger?: () => void;
}

export const PipelineFooter = ({
  done,
  hasMr,
  status,
  pipelineId,
  fixes,
  watchOnly,
  mrState,
  branch,
  onBranchChange,
  action,
  model,
  pending,
  onRetrigger,
}: PipelineFooterProps) => {
  const trimmed = branch.trim();
  const check = () => action(FLOW_ACTION.PIPELINE, pipelineCheckPayload(model, branch));
  const label = trimmed ? "Watch branch" : done ? "Re-check pipeline" : "Check pipeline";

  // H2 honesty: the green line keys off the recorded pipeline status, never
  // the node's terminal — a watch-only or MR-released gate ends `done`
  // without green CI, and the line carries that nuance instead
  const green = status === PIPELINE_STATUS.SUCCESS;
  const pipelineLabel = `Pipeline #${pipelineId ?? "—"}`;
  const recordedStatus = status ?? PIPELINE_STATUS.UNKNOWN;
  let guidance: string;
  if (done && green) {
    guidance = `${pipelineLabel} is green${fixes ? ` after ${fixes} fix run${fixes > 1 ? "s" : ""}` : ""}.`;
  } else if (done && mrState) {
    guidance = `${pipelineLabel} ${recordedStatus} — the MR ${mrState}, the gate released.`;
  } else if (done && watchOnly) {
    guidance = `${pipelineLabel} ${recordedStatus} — watch-only gate recorded the status and continued.`;
  } else if (done) {
    guidance = `${pipelineLabel} ${recordedStatus}.`;
  } else if (hasMr) {
    guidance = "Run the pipeline gate to check CI and auto-fix failures.";
  } else {
    guidance = NO_MR_GUIDANCE;
  }

  return (
    <>
      <span className="text-xs text-muted-foreground">{guidance}</span>
      <div className="flex-1" />
      {onRetrigger && (
        <Button variant="outline" onClick={onRetrigger} disabled={pending}>
          Retrigger pipeline
        </Button>
      )}
      <Input
        aria-label="Branch with an open MR"
        placeholder="Branch with an open MR (optional)"
        className="h-7 w-44 font-mono text-xs"
        value={branch}
        onChange={(e) => onBranchChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") check();
        }}
      />
      <Button onClick={check} disabled={pending}>
        {pending ? <Spinner className="size-3.5" /> : <Eye size={14} />} {label}
      </Button>
    </>
  );
};
