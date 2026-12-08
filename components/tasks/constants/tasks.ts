import {
  BookOpen,
  Bug,
  ChevronDown,
  ChevronUp,
  ChevronsUp,
  CircleDashed,
  CornerDownRight,
  Layers,
  Minus,
  SquareCheckBig,
  type LucideIcon,
} from 'lucide-react';

/** Predefined status buckets (workflow-agnostic, mapped to statusCategory). */
export const STATUS_VALUES: { value: string; label: string }[] = [
  { value: 'To Do', label: 'To Do' },
  { value: 'In Progress', label: 'In Progress' },
  { value: 'Done', label: 'Done' },
];

/** Debounce applied to the table's free-text filter before it refetches. */
export const TEXT_DEBOUNCE_MS = 400;

/** Shared pill recipe for task metadata badges (status / priority / type). */
export const TASK_BADGE_BASE = 'gap-1.5 border-current/15 text-[11px] font-medium';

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
} as const;

export type TaskTone = keyof typeof TASK_TONES;

export const taskToneClass = (tone: TaskTone): string => TASK_TONES[tone];

/** Trimmed badge label, falling back when the provider sent nothing usable. */
export const badgeLabel = (value: string | null | undefined, fallback: string): string => {
  if (!value) return fallback;
  const label = value.trim();
  return label || fallback;
};

type TypeStyle = { className: string; Icon: LucideIcon };

const ISSUE_TYPE_STYLES: [RegExp, TypeStyle][] = [
  [/sub-task|subtask/, { Icon: CornerDownRight, className: TASK_TONES.neutral }],
  [/bug/, { Icon: Bug, className: TASK_TONES.danger }],
  [/story/, { Icon: BookOpen, className: TASK_TONES.success }],
  [/epic/, { Icon: Layers, className: TASK_TONES.accent }],
  [/task/, { Icon: SquareCheckBig, className: TASK_TONES.info }],
];

const DEFAULT_TYPE_STYLE: TypeStyle = {
  Icon: CircleDashed,
  className: TASK_TONES.neutral,
};

/** Issue-type icon + chip tint (sub-task / bug / story / epic / task). */
export const issueTypeStyle = (issueType: string): TypeStyle => {
  const t = (issueType ?? '').toLowerCase();
  for (const [pattern, style] of ISSUE_TYPE_STYLES) {
    if (pattern.test(t)) return style;
  }
  return DEFAULT_TYPE_STYLE;
};

const STATUS_TONE_RULES: [RegExp, TaskTone][] = [
  [/done|closed|resolved|complete|merged/, 'success'],
  [/review/, 'accent'],
  [/progress|testing|in dev/, 'info'],
  [/block|fail|error/, 'danger'],
  [/wait|pending|hold|stale/, 'warning'],
];

export const statusBadgeClass = (status: string): string => {
  const s = (status ?? '').toLowerCase();
  for (const [pattern, tone] of STATUS_TONE_RULES) {
    if (pattern.test(s)) return taskToneClass(tone);
  }
  return taskToneClass('neutral');
};

type PriorityStyle = { className: string; Icon: LucideIcon };

const PRIORITY_STYLES: [RegExp, PriorityStyle][] = [
  [/highest|high|critical|urgent/, { Icon: ChevronsUp, className: TASK_TONES.danger }],
  [/medium|moderate/, { Icon: ChevronUp, className: TASK_TONES.warning }],
  [/low|minor|trivial/, { Icon: ChevronDown, className: TASK_TONES.neutral }],
];

const DEFAULT_PRIORITY_STYLE: PriorityStyle = {
  Icon: Minus,
  className: TASK_TONES.neutral,
};

/** Priority tone + meter icon from one lookup, so color and icon never disagree. */
export const priorityStyle = (priority: string): PriorityStyle => {
  const p = (priority ?? '').toLowerCase();
  for (const [pattern, style] of PRIORITY_STYLES) {
    if (pattern.test(p)) return style;
  }
  return DEFAULT_PRIORITY_STYLE;
};

export const priorityBadgeClass = (priority: string): string => priorityStyle(priority).className;

/** Priority meter icon (high / medium / low / unknown). */
export const priorityIcon = (priority: string): LucideIcon => priorityStyle(priority).Icon;
