"use client";

import type { PipelineConfig } from "@/modules/pipelineConfig/types";
import type { FlowData } from "@/types/flow";
import type { PipelineViewPhase } from "../constants/pipelineViewPhases";
import type { PipelineViewOutput } from "../types/pipelineOutput";
import { getPipelineGateContext } from "../utils/pipelineGateContext";

export interface PipelineGateContextSummaryProps {
  flow: FlowData;
  targetBranch: string;
  output: PipelineViewOutput | null;
  phase: PipelineViewPhase;
  config: PipelineConfig;
}

/** Persistent facts needed to understand a gate before, during, and after review. */
export function PipelineGateContextSummary({
  flow,
  targetBranch,
  output,
  phase,
  config,
}: PipelineGateContextSummaryProps) {
  const context = getPipelineGateContext({ flow, targetBranch, output, phase, config });
  const items = [
    { label: "Target branch", value: context.branch },
    { label: "Merge request", value: context.mr },
    { label: "Pipeline", value: context.pipeline },
    { label: "Fix policy", value: context.fixPolicy },
    { label: "Timeout", value: context.timeout },
  ];

  return (
    <section aria-label="Gate context" className="grid w-full gap-2.5">
      <h3 className="m-0 text-xs font-semibold text-foreground">Gate context</h3>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-2.5 border-y border-border py-3 sm:grid-cols-3">
        {items.map((item) => (
          <div key={item.label} className="min-w-0">
            <dt className="text-[11px] text-muted-foreground">{item.label}</dt>
            <dd className="mt-0.5 break-words text-xs font-medium tabular-nums text-foreground">
              {item.value}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
