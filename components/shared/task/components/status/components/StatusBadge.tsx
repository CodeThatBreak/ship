'use client';
import { SoftPill } from '@/components/shared/pill/SoftPill';
import { badgeLabel } from '@/components/shared/pill/badgeLabel';
import { TASK_STATUS, TASK_STATUS_LABELS, type CanonicalTaskStatus } from '@/constants/taskCanonical';
import { statusPillVariants } from '../constants/statusVariants';
import { StatusIcon } from './StatusIcon';

/**
 * Status pill (soft pills): the text is the provider-verbatim label, the tint
 * and glyph come from the canonical bucket, and the tooltip names the bucket.
 * An empty verbatim label falls back to the canonical label — the sanctioned
 * fallback (the pill must never render blank).
 */
export const StatusBadge = ({
  status,
  canonicalStatus,
  filled = true,
}: {
  status: string;
  canonicalStatus: CanonicalTaskStatus;
  /** `false` drops the pill fill — glyph and label only */
  filled?: boolean;
}) => {
  const variant = canonicalStatus === TASK_STATUS.UNKNOWN ? 'dashed' : 'tinted';
  const label = badgeLabel(status, TASK_STATUS_LABELS[canonicalStatus]);
  return (
    <SoftPill
      variant={variant}
      filled={filled}
      className={statusPillVariants({ status: canonicalStatus })}
      title={TASK_STATUS_LABELS[canonicalStatus]}
      leading={<StatusIcon status={canonicalStatus} />}
    >
      {label}
    </SoftPill>
  );
};