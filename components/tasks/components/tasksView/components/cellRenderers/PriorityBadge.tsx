'use client';
import { MeterBars } from '@/components/shared/meter/MeterBars';
import { SoftPill } from '@/components/shared/pill/SoftPill';
import { TASK_PRIORITY_LABELS, type CanonicalTaskPriority } from '@/constants/taskCanonical';
import { badgeLabel, priorityMeter, taskToneClass, TASK_PRIORITY_BARS } from '../../../../constants/tasks';

/**
 * Priority chip (soft pills): a neutral chip whose signal is the shared
 * bar meter — the lit-bar count is `TASK_PRIORITY_RANK`, so meter and sort
 * order can never disagree. Text is the provider-verbatim label, falling
 * back to the canonical label when the provider sent nothing.
 */
export const PriorityBadge = ({
  priority,
  canonicalPriority,
}: {
  priority: string;
  canonicalPriority: CanonicalTaskPriority;
}) => {
  const label = badgeLabel(priority, TASK_PRIORITY_LABELS[canonicalPriority]);
  const { active, activeClassName } = priorityMeter(canonicalPriority);
  return (
    <SoftPill
      variant="tinted"
      className={taskToneClass('neutral')}
      title={TASK_PRIORITY_LABELS[canonicalPriority]}
      leading={
        <MeterBars
          total={TASK_PRIORITY_BARS}
          active={active}
          activeClassName={activeClassName}
          title={TASK_PRIORITY_LABELS[canonicalPriority]}
        />
      }
    >
      {label}
    </SoftPill>
  );
};