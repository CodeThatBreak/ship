'use client';
import { useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { cn } from 'cn';
import { ActivityRow } from '@/components/flows/panels/components/activityRow/ActivityRow';
import { useNowTick } from '../../../../../hooks/useNowTick';
import { RUN_STEP_STATUS } from '../../constants/verify';
import type { TimelineStep } from '../../types/verifyTimeline';
import { formatDurationOf } from '../../utils/formatVerify';
import { StepNode } from './StepNode';

const isMutedStatus = (status: TimelineStep['status']): boolean =>
  status === RUN_STEP_STATUS.PENDING || status === RUN_STEP_STATUS.SKIPPED;

const stepDurationOf = (args: { step: TimelineStep; now: number; ticking: boolean }): string | null => {
  const { step, now, ticking } = args;
  if (ticking && step.liveDurationSince != null) {
    return formatDurationOf(now - new Date(step.liveDurationSince).getTime());
  }
  if (step.durationMs != null) return formatDurationOf(step.durationMs);
  return null;
};

export function StepItem({ step, last }: { step: TimelineStep; last: boolean }) {
  // running and failed stages start expanded (the design's default-open rule)
  const startsOpen = step.status === RUN_STEP_STATUS.ACTIVE || step.status === RUN_STEP_STATUS.FAILED;
  const [open, setOpen] = useState(startsOpen);
  const ticking = step.status === RUN_STEP_STATUS.ACTIVE && step.liveDurationSince != null;
  const now = useNowTick(ticking);
  const duration = stepDurationOf({ step, now, ticking });
  const itemCount = step.activities.length;
  const muted = isMutedStatus(step.status);

  return (
    <li className={cn('relative pl-8', !last && 'pb-4')}>
      {!last && (
        <span
          aria-hidden
          className={cn(
            'absolute top-6 bottom-0 w-px',
            step.status === RUN_STEP_STATUS.DONE ? 'bg-foreground/25' : 'bg-border'
          )}
          style={{ left: 9 }}
        />
      )}
      <span className="absolute top-0.5 left-0">
        <StepNode status={step.status} />
      </span>
      <button
        type="button"
        onClick={() => setOpen(newOpen => !newOpen)}
        className="flex w-full items-center gap-2 text-left"
        aria-expanded={open}
      >
        <span
          className={cn('text-[13px] font-medium', {
            'text-muted-foreground': muted,
            'text-foreground': !muted,
          })}
        >
          {step.title}
        </span>
        <span className="text-[11px] text-muted-foreground">
          {itemCount} {itemCount === 1 ? 'item' : 'items'}
        </span>
        <span className="flex-1" />
        {duration && <span className="font-mono text-[11px] text-muted-foreground shrink-0">{duration}</span>}
        <ChevronRight
          className={cn(
            'w-4 h-4 text-muted-foreground shrink-0 transition-transform duration-150',
            open && 'rotate-90'
          )}
          aria-hidden
        />
      </button>
      {open && (
        <div className="mt-1 divide-y divide-border/40">
          {step.activities.map(activity => (
            <ActivityRow key={activity.id} a={activity} liveLogs={null} />
          ))}
        </div>
      )}
    </li>
  );
}
