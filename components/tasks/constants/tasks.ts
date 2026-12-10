import {
  Bookmark,
  Bug,
  Circle,
  CircleCheck,
  CircleDashed,
  CircleDot,
  CircleDotDashed,
  CircleHelp,
  CircleMinus,
  CircleX,
  LayoutGrid,
  Plus,
  SquareCheckBig,
  Zap,
  type LucideIcon,
} from 'lucide-react';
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
 * Badge tone palette: one fill/text pair per meaning, shared by every task
 * pill so a hue always means the same thing across the table. Colors are the
 * theme's semantic tokens wherever one exists.
 */
const TASK_TONES = {
  neutral: 'bg-zinc-500/10 text-zinc-400',
  info: 'bg-info/10 text-info',
  success: 'bg-success/10 text-success',
  warning: 'bg-warning/10 text-warning',
  danger: 'bg-destructive/10 text-destructive',
  accent: 'bg-violet-500/10 text-violet-300',
  teal: 'bg-teal-500/10 text-teal-300',
} as const;

export type TaskTone = keyof typeof TASK_TONES;

export const taskToneClass = (tone: TaskTone): string => TASK_TONES[tone];

/**
 * Text-only grey for the outline pill variants (`todo` / `unknown` statuses):
 * the SoftPill outline variant paints the background, so the tone class only
 * carries text color — the `border-current` recipe tints the border to match.
 */
const OUTLINE_NEUTRAL = 'text-zinc-400';

/** Trimmed badge label, falling back when the provider sent nothing usable. */
export const badgeLabel = (value: string | null | undefined, fallback: string): string => {
  if (!value) return fallback;
  const label = value.trim();
  return label || fallback;
};

/**
 * Status pill lookups keyed by canonical status (`docs/canonical-task-fields-plan.md`,
 * "Soft pills"): the tint, variant and icon come from the canonical bucket
 * while the pill's text stays the provider-verbatim label.
 * `todo` / `unknown` are outline variants per the design; `unknown` is dashed.
 */
export const TASK_STATUS_PILL: Record<
  CanonicalTaskStatus,
  { variant: SoftPillVariant; className: string; Icon: LucideIcon }
> = {
  [TASK_STATUS.TODO]: { variant: 'outline', className: OUTLINE_NEUTRAL, Icon: Circle },
  [TASK_STATUS.IN_PROGRESS]: { variant: 'tinted', className: taskToneClass('info'), Icon: CircleDot },
  [TASK_STATUS.IN_REVIEW]: { variant: 'tinted', className: taskToneClass('accent'), Icon: CircleDotDashed },
  [TASK_STATUS.BLOCKED]: { variant: 'tinted', className: taskToneClass('danger'), Icon: CircleMinus },
  [TASK_STATUS.DONE]: { variant: 'tinted', className: taskToneClass('success'), Icon: CircleCheck },
  [TASK_STATUS.CANCELLED]: { variant: 'tinted', className: taskToneClass('neutral'), Icon: CircleX },
  [TASK_STATUS.UNKNOWN]: { variant: 'dashed', className: OUTLINE_NEUTRAL, Icon: CircleDashed },
};

/**
 * Bar colors for the priority meter, keyed by canonical priority. The lit
 * bar count comes from `TASK_PRIORITY_RANK`, so the meter and the sort order
 * can never disagree.
 */
const TASK_PRIORITY_BAR_TONES: Record<CanonicalTaskPriority, string> = {
  [TASK_PRIORITY.LOWEST]: 'bg-info',
  [TASK_PRIORITY.LOW]: 'bg-info',
  [TASK_PRIORITY.MEDIUM]: 'bg-warning',
  [TASK_PRIORITY.HIGH]: 'bg-destructive',
  [TASK_PRIORITY.HIGHEST]: 'bg-destructive',
  [TASK_PRIORITY.UNKNOWN]: 'bg-info',
};

/** The meter's full scale — the highest rank in the canonical vocabulary. */
export const TASK_PRIORITY_BARS = Math.max(...Object.values(TASK_PRIORITY_RANK));

/** Meter config for one canonical priority: lit-bar count + lit-bar tone. */
export const priorityMeter = (priority: CanonicalTaskPriority): { active: number; activeClassName: string } => ({
  active: TASK_PRIORITY_RANK[priority],
  activeClassName: TASK_PRIORITY_BAR_TONES[priority],
});

/**
 * Issue-type tag lookups keyed by canonical issue type: the chip tint plus
 * the solid-tone tile (background + white glyph) rendered as the pill's
 * leading slot.
 */
export const TASK_ISSUE_TYPE_TAG: Record<
  CanonicalTaskIssueType,
  { chipClassName: string; tileClassName: string; TileIcon: LucideIcon }
> = {
  [TASK_ISSUE_TYPE.BUG]: { chipClassName: taskToneClass('danger'), tileClassName: 'bg-destructive', TileIcon: Bug },
  [TASK_ISSUE_TYPE.FEATURE]: { chipClassName: taskToneClass('success'), tileClassName: 'bg-success', TileIcon: Plus },
  [TASK_ISSUE_TYPE.STORY]: { chipClassName: taskToneClass('info'), tileClassName: 'bg-info', TileIcon: Bookmark },
  [TASK_ISSUE_TYPE.TASK]: { chipClassName: taskToneClass('neutral'), tileClassName: 'bg-zinc-600', TileIcon: SquareCheckBig },
  [TASK_ISSUE_TYPE.EPIC]: { chipClassName: taskToneClass('accent'), tileClassName: 'bg-violet-500', TileIcon: Zap },
  [TASK_ISSUE_TYPE.SUBTASK]: { chipClassName: taskToneClass('teal'), tileClassName: 'bg-teal-500', TileIcon: LayoutGrid },
  [TASK_ISSUE_TYPE.UNKNOWN]: { chipClassName: taskToneClass('neutral'), tileClassName: 'bg-zinc-600', TileIcon: CircleHelp },
};

/** Tile glyph color — the solid tone tiles carry a white glyph per the design. */
export const TASK_TILE_GLYPH_CLASS = 'text-white';

/**
 * Predefined status buckets for the filter bar — derived from the canonical
 * bucket projection (`constants/taskCanonical.ts`) so the filter options and
 * the JQL translation share one source of truth.
 */
export const STATUS_VALUES: { value: string; label: string }[] = Object.values(TASK_BUCKETS).map(value => ({
  value,
  label: value,
}));