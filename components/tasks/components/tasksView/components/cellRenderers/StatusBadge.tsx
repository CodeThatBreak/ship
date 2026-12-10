'use client';
import type { ReactElement } from 'react';
import { SoftPill } from '@/components/shared/pill/SoftPill';
import { TASK_STATUS, TASK_STATUS_LABELS, type CanonicalTaskStatus } from '@/constants/taskCanonical';
import { badgeLabel, TASK_STATUS_PILL } from '../../../../constants/tasks';

/**
 * The status glyph from the task-badges design reference: one 14×14 SVG whose
 * marks switch on the canonical status — outline circle, half-filled
 * (in-progress), three-quarter wedge (in-review), minus (blocked), solid disc
 * with a green-900 check (done, per the reference's dark pair), × (cancelled),
 * dashed circle (unknown). All
 * strokes/fills use `currentColor` so the pill's tone class drives them.
 */
const StatusIcon = ({ status }: { status: CanonicalTaskStatus }): ReactElement => (
  <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
    {status === TASK_STATUS.DONE ? (
      <>
        <circle cx="7" cy="7" r="6.5" fill="currentColor" />
        <path d="M4.3 7.2l1.9 1.9 3.5-3.9" fill="none" stroke="#14532d" strokeWidth="1.5" />
      </>
    ) : (
      <circle
        cx="7"
        cy="7"
        r="6"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeDasharray={status === TASK_STATUS.UNKNOWN ? '2.5 2.5' : undefined}
      />
    )}
    {status === TASK_STATUS.IN_PROGRESS && <path d="M7 7V1a6 6 0 0 1 0 12z" fill="currentColor" />}
    {status === TASK_STATUS.IN_REVIEW && <path d="M7 7V1a6 6 0 1 1-6 6z" fill="currentColor" />}
    {status === TASK_STATUS.BLOCKED && <path d="M4 7h6" stroke="currentColor" strokeWidth="1.5" />}
    {status === TASK_STATUS.CANCELLED && <path d="M5 5l4 4M9 5l-4 4" stroke="currentColor" strokeWidth="1.5" />}
  </svg>
);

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
  const { variant, className } = TASK_STATUS_PILL[canonicalStatus];
  const label = badgeLabel(status, TASK_STATUS_LABELS[canonicalStatus]);
  return (
    <SoftPill
      variant={variant}
      filled={filled}
      className={className}
      title={TASK_STATUS_LABELS[canonicalStatus]}
      leading={<StatusIcon status={canonicalStatus} />}
    >
      {label}
    </SoftPill>
  );
};
