'use client';

import { Info } from 'lucide-react';
import { Alert } from '@/components/ui/alert';
import { PIPELINE_STATUS, pipelineStatusVariant } from '@/components/flows/panels/artifacts/constants/pipelineStatus';
import type { PipelineViewOutput } from '../types/pipelineOutputTypes';

/** The gate's current pipeline status as an alert above the panel's tabs
 *  (§2.2): data in, JSX out. A missing output is the honest no-result
 *  state, not an error; green keys off the recorded status, never the
 *  node's terminal. With `previousRun`, the recorded result is labeled as
 *  the previous run (neutral info styling, no green claim): the node is
 *  running or waiting, so a green banner would misattribute the old
 *  episode's result to the current one. A null pipeline id means the gate
 *  never observed a pipeline (MR-state release / watch-mode deadline) —
 *  "Pipeline #— · unknown" is noise, so the absence is stated instead. */
const NO_PIPELINE_RESULT = 'No pipeline was observed during this gate run.';

export function PipelineStatusAlert({
  output,
  previousRun = false,
}: {
  output: PipelineViewOutput | null;
  previousRun?: boolean;
}) {
  if (output === null) {
    return (
      <Alert role="status" className="border-info/20 bg-info/10 text-info">
        <Info size={16} className="shrink-0" />
        <span className="flex-1 text-[12.5px]">No current pipeline result is available.</span>
      </Alert>
    );
  }
  if (previousRun) {
    return (
      <Alert role="status" className="border-info/20 bg-info/10 text-info">
        <Info size={16} className="shrink-0" />
        <span className="flex-1 text-[12.5px]">
          {output.pipelineId === null
            ? 'Previous run — no pipeline was observed.'
            : `Previous run — Pipeline #${output.pipelineId} · ${output.status}`}
          {output.status === PIPELINE_STATUS.SUCCESS && output.fixes
            ? ` after ${output.fixes} fix run${output.fixes > 1 ? 's' : ''}`
            : ''}
          .
        </span>
      </Alert>
    );
  }
  if (output.status === PIPELINE_STATUS.SUCCESS && output.pipelineId !== null) {
    return (
      <Alert className="bg-success/10 text-success">
        <span className="flex-1">
          Pipeline #{output.pipelineId} is green
          {output.fixes ? ` after ${output.fixes} fix run${output.fixes > 1 ? 's' : ''}` : ''}.
        </span>
      </Alert>
    );
  }
  return (
    <Alert
      variant={output.status === PIPELINE_STATUS.FAILED ? 'destructive' : undefined}
      className={pipelineStatusVariant(output.status)}
    >
      <span className="flex-1">
        {output.pipelineId === null ? NO_PIPELINE_RESULT : `Pipeline #${output.pipelineId} · ${output.status}`}
      </span>
    </Alert>
  );
}
