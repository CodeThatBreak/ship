import { Bookmark, Bug, Check, CircleHelp, Plus, Zap, type LucideIcon, DiagramFlowVertical } from 'lucide-react';
import {
  TASK_BUCKETS,
  TASK_ISSUE_TYPE,
  TASK_PRIORITY,
  TASK_PRIORITY_RANK,
  TASK_STATUS,
  type CanonicalTaskIssueType,
  type CanonicalTaskPriority,
  type CanonicalTaskStatus,
} from '@/constants/taskCanonical';
import type { SoftPillVariant } from '@/components/shared/pill/SoftPill';

/** Debounce applied to the table's free-text filter before it refetches. */
export const TEXT_DEBOUNCE_MS = 400;

/**
 * Tone palette from the task-badges design reference, dark pairs: the app
 * is dark throughout (app/globals.css `:root`), so the reference's dark
 * values are the base classes here — -900 tints with -200 ink for status,
 * gray-800 chips for priority, -900 tints with solid -600 tiles for issue
 * types. Easy to scan by color; if a light theme ever lands, restore the
 * reference's light pairs behind `dark:` variants.
 */

/** Trimmed badge label, falling back when the provider sent nothing usable. */
export const badgeLabel = (value: string | null | undefined, fallback: string): string => {
  if (!value) return fallback;
  const label = value.trim();
  return label || fallback;
};

/**
 * Status pill lookups keyed by canonical status: the design's tint class and
 * SoftPill variant per bucket, while the pill's text stays the
 * provider-verbatim label. Only `unknown` is dashed per the design.
 */
export const TASK_STATUS_PILL: Record<CanonicalTaskStatus, { variant: SoftPillVariant; className: string }> = {
  [TASK_STATUS.TODO]: { variant: 'tinted', className: 'bg-gray-800 text-gray-300' },
  [TASK_STATUS.IN_PROGRESS]: { variant: 'tinted', className: 'bg-blue-900 text-blue-200' },
  [TASK_STATUS.IN_REVIEW]: { variant: 'tinted', className: 'bg-purple-900 text-purple-200' },
  [TASK_STATUS.BLOCKED]: { variant: 'tinted', className: 'bg-red-900 text-red-200' },
  [TASK_STATUS.DONE]: { variant: 'tinted', className: 'bg-green-900 text-green-200' },
  [TASK_STATUS.CANCELLED]: { variant: 'tinted', className: 'bg-gray-800 text-gray-300' },
  [TASK_STATUS.UNKNOWN]: { variant: 'dashed', className: 'border-gray-500 text-gray-300' },
};

/**
 * Neutral priority chip: the design's dark gray-800 fill with gray-100 ink;
 * only the signal bars carry the level color.
 */
export const TASK_PRIORITY_CHIP_CLASS = 'bg-gray-800 text-gray-100';

/**
 * Lit-bar fills per canonical priority, verbatim from the design reference.
 * The lit-bar count comes from `TASK_PRIORITY_RANK`, so the meter and the
 * sort order can never disagree.
 */
const TASK_PRIORITY_BAR_FILLS: Record<CanonicalTaskPriority, string> = {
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
  activeFill: TASK_PRIORITY_BAR_FILLS[priority],
});

/**
 * Issue-type tag lookups keyed by canonical issue type: the design's dark
 * -900 tint (gray-800 for task/unknown) with gray-100 ink, the solid -600
 * tile class, and the Lucide glyph rendered white on the tile.
 */
export const TASK_ISSUE_TYPE_TAG: Record<
  CanonicalTaskIssueType,
  { chipClassName: string; tileClassName: string; Icon: LucideIcon }
> = {
  [TASK_ISSUE_TYPE.BUG]: { chipClassName: 'bg-red-900 text-gray-100', tileClassName: 'bg-red-600', Icon: Bug },
  [TASK_ISSUE_TYPE.FEATURE]: { chipClassName: 'bg-green-900 text-gray-100', tileClassName: 'bg-green-600', Icon: Plus },
  [TASK_ISSUE_TYPE.STORY]: { chipClassName: 'bg-blue-900 text-gray-100', tileClassName: 'bg-blue-600', Icon: Bookmark },
  [TASK_ISSUE_TYPE.TASK]: { chipClassName: 'bg-gray-800 text-gray-100', tileClassName: 'bg-gray-600', Icon: Check },
  [TASK_ISSUE_TYPE.EPIC]: { chipClassName: 'bg-purple-900 text-gray-100', tileClassName: 'bg-purple-600', Icon: Zap },
  [TASK_ISSUE_TYPE.SUBTASK]: {
    chipClassName: 'bg-teal-900 text-gray-100',
    tileClassName: 'bg-teal-600',
    Icon: DiagramFlowVertical,
  },
  [TASK_ISSUE_TYPE.UNKNOWN]: {
    chipClassName: 'bg-gray-800 text-gray-100',
    tileClassName: 'bg-gray-500',
    Icon: CircleHelp,
  },
};

/**
 * Predefined status buckets for the filter bar — derived from the canonical
 * bucket projection (`constants/taskCanonical.ts`) so the filter options and
 * the JQL translation share one source of truth.
 */
export const STATUS_VALUES: { value: string; label: string }[] = Object.values(TASK_BUCKETS).map(value => ({
  value,
  label: value,
}));
