'use client';
import { Fragment } from 'react';
import { CheckCircle2, Circle, CircleDashed, Loader2, XCircle } from 'lucide-react';
import type { RunStep, RunStepStatus } from '../types/verifyRun';
import { VERIFY_STEP_LABEL } from '../constants/verify';

const STATUS_ICON: Record<RunStepStatus, typeof Circle> = {
  done: CheckCircle2,
  active: Loader2,
  pending: Circle,
  failed: XCircle,
  skipped: CircleDashed,
};

const STATUS_TONE: Record<RunStepStatus, string> = {
  done: 'text-success',
  active: 'text-info',
  pending: 'text-muted-foreground',
  failed: 'text-destructive',
  skipped: 'text-muted-foreground/50',
};

/** The verify run's step tracker: one stage per engine phase, driven by the
 *  pure derivations in `utils/verifyRun` — the live run's "what step am I on". */
export function VerifyStepTracker({ steps }: { steps: RunStep[] }) {
  return (
    <div className="flex items-center gap-1.5 flex-wrap" aria-label="Verify run steps">
      {steps.map((step, i) => {
        const Icon = STATUS_ICON[step.status];
        return (
          <Fragment key={step.id}>
            {i > 0 && <span className="h-px w-3 bg-border shrink-0" aria-hidden />}
            <span className={`flex items-center gap-1 text-[12px] font-medium ${STATUS_TONE[step.status]}`}>
              <Icon size={13} className={step.status === 'active' ? 'animate-pulse' : ''} aria-hidden />
              {VERIFY_STEP_LABEL[step.id]}
              {step.detail && <span className="text-muted-foreground font-normal">· {step.detail}</span>}
            </span>
          </Fragment>
        );
      })}
    </div>
  );
}
