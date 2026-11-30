"use client";

import { CheckCheck, Play, RotateCcw, Square } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  PIPELINE_VIEW_PHASE,
  type PipelineViewPhase,
} from "../constants/pipelineViewPhases";
import type { PipelineViewOutput } from "../types/pipelineOutput";
import { getPipelineGuidance } from "../utils/pipelineGuidance";

export interface PipelineFooterProps {
  phase: PipelineViewPhase;
  hasMr: boolean;
  output: PipelineViewOutput | null;
  onOpenInput: () => void;
  onRetrigger?: () => void;
  onApprove?: () => void;
  onCancel?: () => void;
  pending: boolean;
}

export function PipelineFooter({
  phase,
  hasMr,
  output,
  onOpenInput,
  onRetrigger,
  onApprove,
  onCancel,
  pending,
}: PipelineFooterProps) {
  const done = phase === PIPELINE_VIEW_PHASE.SUCCEEDED
    || phase === PIPELINE_VIEW_PHASE.COMPLETED;
  const terminal = done || phase === PIPELINE_VIEW_PHASE.FAILED;
  const waiting = phase === PIPELINE_VIEW_PHASE.WAITING;
  const awaitingApproval = phase === PIPELINE_VIEW_PHASE.AWAITING_APPROVAL;
  const approved = phase === PIPELINE_VIEW_PHASE.APPROVED;
  let guidance: string;
  if (awaitingApproval) {
    guidance = "Review the recorded result, then approve to continue or cancel this gate.";
  } else if (approved) {
    guidance = "Gate approved. The recorded pipeline result remains available above.";
  } else if (waiting) {
    guidance = "The gate is waiting for CI. Cancelling stops this gate run.";
  } else {
    guidance = getPipelineGuidance({ done, hasMr, output });
  }

  return (
    <div className="flex w-full flex-wrap items-center gap-3">
      <span className="min-w-0 flex-1 basis-full text-xs text-muted-foreground sm:basis-auto">
        {guidance}
      </span>
      {(waiting || awaitingApproval) && onCancel && (
        <Button variant="outline" onClick={onCancel} disabled={pending}>
          <Square size={12} /> Cancel gate
        </Button>
      )}
      {awaitingApproval && onApprove && (
        <Button className="ml-auto" onClick={onApprove} disabled={pending}>
          <CheckCheck size={14} /> Approve & continue
        </Button>
      )}
      {terminal && onRetrigger && output && output.pipelineId !== null && (
        <Button variant="outline" onClick={onRetrigger} disabled={pending}>
          <RotateCcw size={14} /> Retry pipeline #{output.pipelineId}
        </Button>
      )}
      {terminal && (
        <Button className="ml-auto" onClick={onOpenInput} disabled={pending}>
          <Play size={14} /> Re-run CI gate
        </Button>
      )}
    </div>
  );
}
