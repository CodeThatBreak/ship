'use client';
import { HeartPulse } from 'lucide-react';
import { Card } from '@/components/ui/card';
import type { TimelineStep } from '../../types/verifyTimeline';
import type { HealthWindow, VerifyProgressMeta } from '../../types/verifyRun';
import { VerifyCountdown } from './VerifyCountdown';
import { VerifyTimeline } from '../timeline/VerifyTimeline';

const CountdownRow = ({ progress, healthWindow }: { progress: VerifyProgressMeta | null; healthWindow: HealthWindow | null }) => (
  <div className="-mx-3.5 mb-3 flex flex-row items-stretch gap-2 border-b border-border/60 px-3.5 pb-3">
    {/* the health wait's budget — the dominant clock while the app boots or
        re-probes (it can expire long before the run does) */}
    {healthWindow != null && (
      <VerifyCountdown label="Health check timeout" icon={HeartPulse} deadlineAt={healthWindow.deadlineAt} />
    )}
    {/* the run's durable deadline (the whole-run timeout_ms) */}
    {progress?.deadlineAt != null && <VerifyCountdown label="Run deadline" deadlineAt={progress.deadlineAt} />}
  </div>
);

const FixBudgetNote = ({ progress, maxFixAttempts }: { progress: VerifyProgressMeta | null; maxFixAttempts: number }) => {
  if (maxFixAttempts <= 0) return null;
  return (
    <p className="mt-3 pt-2 border-t border-border/60 text-[11px] text-muted-foreground m-0">
      fix budget: {progress?.fixes ?? 0}/{maxFixAttempts} used — each failed verification spends one fix run
    </p>
  );
};

/** The run card: deadline countdowns (while running), the stage timeline
 *  and the fix-budget note. Hidden while the node is pending (nothing has
 *  run yet — the deployment card is the whole panel then). */
export function VerifyRunCard(args: {
  pending: boolean;
  running: boolean;
  progress: VerifyProgressMeta | null;
  healthWindow: HealthWindow | null;
  steps: TimelineStep[];
  maxFixAttempts: number;
}) {
  if (args.pending) return null;
  const showCountdowns = args.running && (args.progress?.deadlineAt != null || args.healthWindow != null);
  return (
    <Card className="p-3.5 mb-3.5">
      {showCountdowns && <CountdownRow progress={args.progress} healthWindow={args.healthWindow} />}
      <VerifyTimeline steps={args.steps} />
      <FixBudgetNote progress={args.progress} maxFixAttempts={args.maxFixAttempts} />
    </Card>
  );
}
