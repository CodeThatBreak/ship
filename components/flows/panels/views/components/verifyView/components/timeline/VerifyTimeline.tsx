'use client';
import type { TimelineStep } from '../../types/verifyTimeline';
import { StepItem } from './StepItem';

/** The verify run's timeline (the ActivitySteps design): a vertical stage list
 *  — Sandbox up → Health check → Verifying → (Fix loop) → Teardown — each
 *  stage collapsible with the concrete activities behind it. A stage's
 *  open-state resets when its status changes (the `key` reset rule, §2.6) so
 *  a newly-active or newly-failed stage opens on its own. */
export function VerifyTimeline({ steps }: { steps: TimelineStep[] }) {
  return (
    <ol className="relative w-full" aria-label="Verify run timeline">
      {steps.map((step, index) => (
        <StepItem key={`${step.id}:${step.status}`} step={step} last={index === steps.length - 1} />
      ))}
    </ol>
  );
}
