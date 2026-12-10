import { TASK_PRIORITY, TASK_PRIORITY_RANK, type CanonicalTaskPriority } from '@/constants/taskCanonical';

/**
 * Lit-bar fills per canonical priority, verbatim from the design reference.
 * The lit-bar count comes from `TASK_PRIORITY_RANK`, so the meter and the
 * sort order can never disagree. These are SVG fill attributes (hexes), not
 * classes — cva variants don't apply, so the lookup stays a plain record.
 */
const PRIORITY_BAR_FILLS: Record<CanonicalTaskPriority, string> = {
  [TASK_PRIORITY.LOWEST]: '#a1a1aa',
  [TASK_PRIORITY.LOW]: '#38bdf8',
  [TASK_PRIORITY.MEDIUM]: '#fbbf24',
  [TASK_PRIORITY.HIGH]: '#fb923c',
  [TASK_PRIORITY.HIGHEST]: '#f87171',
  [TASK_PRIORITY.UNKNOWN]: '#a1a1aa',
};

/** Fill of the meter's unlit bars in the design reference (dark pair). */
export const TASK_PRIORITY_BAR_INACTIVE_FILL = '#52525b';

/** The meter's full scale — the highest rank in the canonical vocabulary. */
export const TASK_PRIORITY_BARS = Math.max(...Object.values(TASK_PRIORITY_RANK));

/** Meter config for one canonical priority: lit-bar count + lit-bar fill. */
export const priorityMeter = (priority: CanonicalTaskPriority): { active: number; activeFill: string } => ({
  active: TASK_PRIORITY_RANK[priority],
  activeFill: PRIORITY_BAR_FILLS[priority],
});
