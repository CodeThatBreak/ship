'use client';
import { SoftPill } from '@/components/shared/pill/SoftPill';
import { TASK_STATUS_LABELS, type CanonicalTaskStatus } from '@/constants/taskCanonical';
import { badgeLabel, TASK_STATUS_PILL } from '../../../../constants/tasks';

/**
 * Status pill (soft pills): the text is the provider-verbatim label, the tint
 * and icon come from the canonical bucket, and the tooltip names the bucket.
 * An empty verbatim label falls back to the canonical label — the sanctioned
 * fallback (the pill must never render blank).
 */
export const StatusBadge = ({
  status,
  canonicalStatus,
}: {
  status: string;
  canonicalStatus: CanonicalTaskStatus;
}) => {
  const { variant, className, Icon } = TASK_STATUS_PILL[canonicalStatus];
  const label = badgeLabel(status, TASK_STATUS_LABELS[canonicalStatus]);
  return (
    <SoftPill
      variant={variant}
      className={className}
      title={TASK_STATUS_LABELS[canonicalStatus]}
      leading={<Icon aria-hidden="true" />}
    >
      {label}
    </SoftPill>
  );
};