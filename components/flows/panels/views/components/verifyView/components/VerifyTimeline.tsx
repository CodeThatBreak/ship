'use client';
import { useState } from 'react';
import { Check, ChevronRight, Loader2, X } from 'lucide-react';
import { cn } from 'cn';
import type { RunStepStatus } from '../types/verifyRun';
import type { TimelineStep } from '../types/verifyTimeline';
import type { LiveLogsState } from '@/components/flows/panels/components/activityRow/types/activityRow';
import { ActivityRow } from '@/components/flows/panels/components/activityRow/ActivityRow';
import { useNowTick } from '../../../../hooks/useNowTick';
import { formatDurationOf } from '../utils/verifyTimeline';

/** The step's status node: filled = done, spinner = active, red = failed,
 *  dashed = pending/skipped (the ActivitySteps design's step circles). */
const StepNode = ({ status }: { status: RunStepStatus }) => {
  const base = 'relative z-10 flex w-5 h-5 items-center justify-center rounded-full border bg-background shrink-0';
  if (status === 'done') {
    return (
      <span className={cn(base, 'border-primary bg-primary text-primary-foreground')}>
        <Check className="w-3 h-3" strokeWidth={3} />
      </span>
    );
  }
  if (status === 'active') {
    return (
      <span className={cn(base, 'border-primary text-primary')}>
        <Loader2 className="w-3 h-3 animate-spin" />
      </span>
    );
  }
  if (status === 'failed') {
    return (
      <span className={cn(base, 'border-destructive bg-destructive text-white')}>
        <X className="w-3 h-3" strokeWidth={3} />
      </span>
    );
  }
  return <span className={cn(base, 'border-dashed border-muted-foreground/50')} />;
};

const Chevron = ({ open }: { open: boolean }) => (
  <ChevronRight
    className="w-4 h-4 text-muted-foreground shrink-0 transition-transform duration-150"
    style={{ transform: open ? 'rotate(90deg)' : 'none' }}
    aria-hidden
  />
);

const StepItem = ({
  step,
  last,
  liveLogs,
}: {
  step: TimelineStep;
  last: boolean;
  liveLogs: LiveLogsState | null;
}) => {
  // running and failed stages start expanded (the design's default-open rule)
  const [open, setOpen] = useState(step.status === 'active' || step.status === 'failed');
  const ticking = step.status === 'active' && step.liveDurationSince != null;
  const now = useNowTick(ticking);
  const elapsed =
    ticking && step.liveDurationSince != null
      ? formatDurationOf(now - new Date(step.liveDurationSince).getTime())
      : null;
  const duration = elapsed ?? (step.durationMs != null ? formatDurationOf(step.durationMs) : null);
  const n = step.activities.length;

  return (
    <li className={cn('relative pl-8', last ? '' : 'pb-4')}>
      {!last && (
        <span
          aria-hidden
          className={cn('absolute top-6 bottom-0 w-px', step.status === 'done' ? 'bg-foreground/25' : 'bg-border')}
          style={{ left: 9 }}
        />
      )}
      <span className="absolute top-0.5 left-0">
        <StepNode status={step.status} />
      </span>
      <button
        type="button"
        onClick={() => setOpen(o => !o)}
        className="flex w-full items-center gap-2 text-left"
        aria-expanded={open}
      >
        <span
          className={cn(
            'text-[13px] font-medium',
            step.status === 'pending' || step.status === 'skipped' ? 'text-muted-foreground' : 'text-foreground'
          )}
        >
          {step.title}
        </span>
        <span className="text-[11px] text-muted-foreground">
          {n} {n === 1 ? 'item' : 'items'}
        </span>
        <span className="flex-1" />
        {duration && <span className="font-mono text-[11px] text-muted-foreground shrink-0">{duration}</span>}
        <Chevron open={open} />
      </button>
      {open && (
        <div className="mt-1 divide-y divide-border/40">
          {step.activities.map(a => (
            <ActivityRow key={a.id} a={a} liveLogs={a.stream ? liveLogs : null} />
          ))}
        </div>
      )}
    </li>
  );
};

/** The verify run's timeline (the ActivitySteps design): a vertical stage list
 *  — Sandbox up → Health check → Verifying → (Fix loop) → Teardown — each
 *  stage collapsible with the concrete activities behind it. A stage's
 *  open-state resets when its status changes (the `key` reset rule, §2.6) so
 *  a newly-active or newly-failed stage opens on its own. */
export function VerifyTimeline({ steps, liveLogs }: { steps: TimelineStep[]; liveLogs: LiveLogsState | null }) {
  return (
    <ol className="relative w-full" aria-label="Verify run timeline">
      {steps.map((step, i) => (
        <StepItem key={`${step.id}:${step.status}`} step={step} last={i === steps.length - 1} liveLogs={liveLogs} />
      ))}
    </ol>
  );
}
