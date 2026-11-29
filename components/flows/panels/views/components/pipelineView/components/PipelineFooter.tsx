"use client";

import { Eye, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { PipelineViewOutput } from "../types/pipelineOutput";
import { getPipelineGuidance } from "../utils/pipelineGuidance";

export interface PipelineFooterProps {
  done: boolean;
  hasMr: boolean;
  output: PipelineViewOutput | null;
  onOpenInput: () => void;
  onRetrigger?: () => void;
  pending: boolean;
}

export function PipelineFooter({
  done,
  hasMr,
  output,
  onOpenInput,
  onRetrigger,
  pending,
}: PipelineFooterProps) {
  const guidance = getPipelineGuidance({ done, hasMr, output });

  return (
    <div className="flex w-full flex-wrap items-center gap-3">
      <span className="min-w-0 flex-1 basis-full text-xs text-muted-foreground sm:basis-auto">
        {guidance}
      </span>
      {onRetrigger && (
        <Button variant="outline" onClick={onRetrigger} disabled={pending}>
          <RotateCcw size={14} /> Retrigger pipeline
        </Button>
      )}
      <Button className="ml-auto" onClick={onOpenInput} disabled={pending}>
        <Eye size={14} /> {done ? "Re-check pipeline" : "Check pipeline"}
      </Button>
    </div>
  );
}
