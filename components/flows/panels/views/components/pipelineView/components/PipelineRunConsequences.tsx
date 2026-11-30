"use client";

import type { PipelineConfig } from "@/modules/pipelineConfig/types";
import { getPipelineRunConsequences } from "../utils/pipelineConsequences";

export function PipelineRunConsequences({ config }: { config: PipelineConfig }) {
  const consequences = getPipelineRunConsequences(config);

  return (
    <section aria-labelledby="pipeline-run-consequences-title" className="grid gap-2">
      <h3 id="pipeline-run-consequences-title" className="m-0 text-sm font-semibold">
        What this run can do
      </h3>
      <ul className="m-0 grid list-disc gap-1 pl-5 text-[13px] text-muted-foreground">
        {consequences.map((consequence) => (
          <li key={consequence}>{consequence}</li>
        ))}
      </ul>
    </section>
  );
}
