import {
  TASK_ISSUE_TYPE,
  TASK_PRIORITY,
  TASK_STATUS,
  type CanonicalTaskIssueType,
  type CanonicalTaskPriority,
  type CanonicalTaskStatus,
} from '@/constants/taskCanonical';

import type { TaskFieldKind, TaskLabelSource, TaskMappingRule } from './types';

/**
 * Pure, client-safe resolution for task field mappings
 * (`docs/canonical-task-fields-plan.md`). Pattern semantics: case-insensitive
 * substring match over the provider's verbatim label, first match wins down
 * the ordered rule list. A pattern's `|`-separated parts are alternatives —
 * each part is matched as a plain substring (e.g. `done|merged` matches
 * either word), which is what lets the transcribed regex tables stay verbatim
 * rule data. A later `/regex/` syntax upgrade keeps this stored shape.
 * The settings editor's live preview imports these directly, so its preview
 * and the server's mapping can never drift.
 */

/** The canonical value each field kind resolves to. */
export type TaskCanonicalValueFor<K extends TaskFieldKind> = {
  status: CanonicalTaskStatus;
  priority: CanonicalTaskPriority;
  issueType: CanonicalTaskIssueType;
}[K];

/** The canonical `unknown` sentinel per field kind. */
const UNKNOWN_BY_KIND = {
  status: TASK_STATUS.UNKNOWN,
  priority: TASK_PRIORITY.UNKNOWN,
  issueType: TASK_ISSUE_TYPE.UNKNOWN,
} as const satisfies Record<TaskFieldKind, string>;

/** The closed canonical value set per field kind, for target validation. */
const CANONICAL_VALUES_BY_KIND = {
  status: Object.values(TASK_STATUS),
  priority: Object.values(TASK_PRIORITY),
  issueType: Object.values(TASK_ISSUE_TYPE),
} as const satisfies Record<TaskFieldKind, readonly string[]>;

/**
 * Case-insensitive substring match of a label against one pattern; a
 * `|`-separated pattern is a set of alternatives, any of which may match.
 * Empty alternatives (e.g. a stray `|`) never match.
 */
const matchesPattern = (label: string, pattern: string): boolean =>
  pattern
    .toLowerCase()
    .split('|')
    .some(alternative => alternative.length > 0 && label.includes(alternative));

/**
 * Resolve a provider label to its canonical value: first matching rule's
 * target wins; a target outside the kind's closed canonical set (or no match,
 * or an empty label) resolves to that kind's `unknown`.
 */
export const resolveCanonical = <K extends TaskFieldKind>(
  kind: K,
  rules: readonly TaskMappingRule[],
  label: string | null | undefined,
): TaskCanonicalValueFor<K> => {
  const haystack = (label ?? '').trim().toLowerCase();
  const target = rules.find(rule => matchesPattern(haystack, rule.pattern))?.target;
  const allowed: readonly string[] = CANONICAL_VALUES_BY_KIND[kind];
  if (!target || !allowed.includes(target)) {
    return UNKNOWN_BY_KIND[kind] as TaskCanonicalValueFor<K>;
  }
  return target as TaskCanonicalValueFor<K>;
};

/** Type guard for canonical status values. */
export const isCanonicalTaskStatus = (value: string): value is CanonicalTaskStatus =>
  (CANONICAL_VALUES_BY_KIND.status as readonly string[]).includes(value);

/** Type guard for canonical priority values. */
export const isCanonicalTaskPriority = (value: string): value is CanonicalTaskPriority =>
  (CANONICAL_VALUES_BY_KIND.priority as readonly string[]).includes(value);

/** Type guard for canonical issue-type values. */
export const isCanonicalTaskIssueType = (value: string): value is CanonicalTaskIssueType =>
  (CANONICAL_VALUES_BY_KIND.issueType as readonly string[]).includes(value);

/**
 * Distinct verbatim labels (for one field kind) that currently resolve to
 * `unknown` under `rules` — the settings editor's quick-add source. Labels are
 * trimmed, deduplicated case-insensitively (matching is case-insensitive, so
 * same-key labels would get identical rules), and empty labels are skipped.
 */
export const unmappedLabels = (
  tasks: readonly TaskLabelSource[],
  kind: TaskFieldKind,
  rules: readonly TaskMappingRule[],
): string[] => {
  const seen = new Set<string>();
  const labels: string[] = [];
  for (const task of tasks) {
    const label = (task[kind] ?? '').trim();
    if (!label) continue;
    const key = label.toLowerCase();
    if (seen.has(key)) continue;
    if (resolveCanonical(kind, rules, label) !== UNKNOWN_BY_KIND[kind]) continue;
    seen.add(key);
    labels.push(label);
  }
  return labels;
};
