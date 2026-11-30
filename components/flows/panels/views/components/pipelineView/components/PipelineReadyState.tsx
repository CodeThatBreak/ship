"use client";

import type { ReactNode } from "react";
import { Play, ListChecks } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  PIPELINE_BRANCH_REQUIREMENT,
  type PipelineBranchRequirement,
} from "../constants/pipelineBranchRequirement";

export interface PipelineReadyStateProps {
  hasMr: boolean;
  branchRequirement: PipelineBranchRequirement;
  contextSummary: ReactNode;
  onOpenInput: () => void;
  pending: boolean;
}

export function PipelineReadyState({
  hasMr,
  branchRequirement,
  contextSummary,
  onOpenInput,
  pending,
}: PipelineReadyStateProps) {
  let guidance = "Run against the current merge request, or choose another branch.";
  if (branchRequirement === PIPELINE_BRANCH_REQUIREMENT.REQUIRED) {
    guidance = "Enter a branch with an open MR in the run dialog to attach this gate.";
  } else if (branchRequirement === PIPELINE_BRANCH_REQUIREMENT.AMBIGUOUS) {
    guidance = "Choose a branch with an open MR; this flow has multiple merge requests.";
  } else if (!hasMr) {
    guidance = "Run on the selected branch, or choose another branch with an open MR.";
  }

  return (
    <section className="flex flex-1 flex-col items-center justify-center px-5 py-10 text-center">
      <div className="mb-4 flex size-11 items-center justify-center rounded-full border border-info/20 bg-info/10 text-info">
        <ListChecks size={20} />
      </div>
      <h3 className="m-0 text-[15px] font-semibold text-foreground">Ready to run CI gate</h3>
      <p className="m-0 mt-2 max-w-[380px] text-[13px] leading-relaxed text-muted-foreground">
        {guidance}
      </p>
      <div className="mt-5 w-full max-w-[480px]">{contextSummary}</div>
      <Button className="mt-5" onClick={onOpenInput} disabled={pending}>
        <Play size={14} /> Run CI gate
      </Button>
    </section>
  );
}
