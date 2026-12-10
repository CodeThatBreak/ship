'use client';
import { MeterBars } from '@/components/shared/meter/MeterBars';
import { SoftPill } from '@/components/shared/pill/SoftPill';
import { badgeLabel } from '@/components/shared/pill/badgeLabel';
import { TASK_PRIORITY_LABELS, type CanonicalTaskPriority } from '@/constants/taskCanonical';
import { TASK_PRIORITY_CHIP_CLASS } from '../constants/priorityChip';
import { priorityMeter, TASK_PRIORITY_BARS, TASK_PRIORITY_BAR_INACTIVE_FILL } from '../constants/priorityMeter';

/**
 * Priority chip (soft pills): a neutral chip whose signal is the shared
 * bar meter — the lit-bar count is `TASK_PRIORITY_RANK`, so meter and sort
 * order can never disagree. Text is the provider-verbatim label, falling
 * back to the canonical label when the provider sent nothing.
 */
export const PriorityBadge = ({
  priority,
  canonicalPriority,
  filled = true,
}: {
  priority: string;
  canonicalPriority: CanonicalTaskPriority;
  /** `false` drops the chip fill — meter and label only */
  filled?: boolean;
}) => {
  const label = badgeLabel(priority, TASK_PRIORITY_LABELS[canonicalPriority]);
  const { active, activeFill } = priorityMeter(canonicalPriority);
  return (
    <SoftPill
      variant="tinted"
      filled={filled}
      className={TASK_PRIORITY_CHIP_CLASS}
      title={TASK_PRIORITY_LABELS[canonicalPriority]}
      leading={
        <MeterBars
          total={TASK_PRIORITY_BARS}
          active={active}
          activeFill={activeFill}
          inactiveFill={TASK_PRIORITY_BAR_INACTIVE_FILL}
          title={TASK_PRIORITY_LABELS[canonicalPriority]}
        />
      }
    >
      {label}
    </SoftPill>
  );
};