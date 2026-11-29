"use client";

import { Eye, ListChecks } from "lucide-react";
import { Button } from "@/components/ui/button";

export interface PipelineReadyStateProps {
  hasMr: boolean;
  onOpenInput: () => void;
  pending: boolean;
}

export function PipelineReadyState({
  hasMr,
  onOpenInput,
  pending,
}: PipelineReadyStateProps) {
  return (
    <section className="flex flex-1 flex-col items-center justify-center px-5 py-10 text-center">
      <div className="mb-4 flex size-11 items-center justify-center rounded-full border border-info/20 bg-info/10 text-info">
        <ListChecks size={20} />
      </div>
      <h3 className="m-0 text-[15px] font-semibold text-foreground">Ready to check CI</h3>
      <p className="m-0 mt-2 max-w-[380px] text-[13px] leading-relaxed text-muted-foreground">
        {hasMr
          ? "Check the current merge request, or choose another branch in the run dialog."
          : "Choose a branch with an open MR in the run dialog to attach this gate."}
      </p>
      <Button className="mt-5" onClick={onOpenInput} disabled={pending}>
        <Eye size={14} /> Check pipeline
      </Button>
    </section>
  );
}
