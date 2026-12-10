'use client';
import type { ReactElement } from 'react';
import { TASK_STATUS, type CanonicalTaskStatus } from '@/constants/taskCanonical';

/**
 * The status glyph from the task-badges design reference: one 14×14 SVG whose
 * marks switch on the canonical status — outline circle, half-filled
 * (in-progress), three-quarter wedge (in-review), minus (blocked), solid disc
 * with a green-900 check (done, per the reference's dark pair), × (cancelled),
 * dashed circle (unknown). All strokes/fills use `currentColor` so the pill's
 * tone class drives them.
 */
export const StatusIcon = ({ status }: { status: CanonicalTaskStatus }): ReactElement => (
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