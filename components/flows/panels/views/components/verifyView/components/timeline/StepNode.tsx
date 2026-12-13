'use client';
import { Check, Loader2, X } from 'lucide-react';
import { cn } from 'cn';
import { RUN_STEP_STATUS } from '../../constants/verify';
import type { RunStepStatus } from '../../types/verifyRun';

const BASE_CLASS =
  'relative z-10 flex w-5 h-5 items-center justify-center rounded-full border bg-background shrink-0';

/** The step's status node: filled = done, spinner = active, red = failed,
 *  dashed = pending/skipped (the ActivitySteps design's step circles). */
export function StepNode({ status }: { status: RunStepStatus }) {
  if (status === RUN_STEP_STATUS.DONE) {
    return (
      <span className={cn(BASE_CLASS, 'border-primary bg-primary text-primary-foreground')}>
        <Check className="w-3 h-3" strokeWidth={3} />
      </span>
    );
  }
  if (status === RUN_STEP_STATUS.ACTIVE) {
    return (
      <span className={cn(BASE_CLASS, 'border-primary text-primary')}>
        <Loader2 className="w-3 h-3 animate-spin" />
      </span>
    );
  }
  if (status === RUN_STEP_STATUS.FAILED) {
    return (
      <span className={cn(BASE_CLASS, 'border-destructive bg-destructive text-white')}>
        <X className="w-3 h-3" strokeWidth={3} />
      </span>
    );
  }
  return <span className={cn(BASE_CLASS, 'border-dashed border-muted-foreground/50')} />;
}
