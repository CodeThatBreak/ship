import { PIPELINE_STATUS } from '@/components/flows/panels/artifacts/constants/pipelineStatus';
import { PIPELINE_VIEW_PHASE } from '../constants/pipelineViewPhases';
import type { PipelineViewPhase } from '../constants/pipelineViewPhases';
import type { PipelineViewOutput } from '../types/pipelineOutputTypes';

export function canRetriggerPipeline(phase: PipelineViewPhase, output: PipelineViewOutput | null): boolean {
  return (
    phase === PIPELINE_VIEW_PHASE.FAILED &&
    output !== null &&
    output.pipelineId !== null &&
    output.status === PIPELINE_STATUS.FAILED
  );
}
