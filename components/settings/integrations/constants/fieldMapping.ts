/** Feature constants for the per-instance field-mapping editor
 *  (docs/canonical-task-fields-plan.md, PR 4): field kinds, canonical labels,
 *  defaults and user-facing copy — no raw domain strings in the components. */
import {
  TASK_ISSUE_TYPE,
  TASK_ISSUE_TYPE_LABELS,
  TASK_PRIORITY,
  TASK_PRIORITY_LABELS,
  TASK_STATUS,
  TASK_STATUS_LABELS,
} from '@/constants/taskCanonical';
import { TASK_MAPPING_PATTERN_MAX, TASK_MAPPING_RULES_MAX } from '@/modules/taskMapping/schemas';
import type { TaskFieldKind, TaskFieldMappingConfig } from '@/modules/taskMapping/types';

/** The editor's field kinds, in display order. */
export const TASK_FIELD_KINDS = ['status', 'priority', 'issueType'] as const satisfies readonly TaskFieldKind[];

/** Type guard for the closed field-kind set. */
export const isTaskFieldKind = (value: unknown): value is TaskFieldKind =>
  (TASK_FIELD_KINDS as readonly TaskFieldKind[]).includes(value as TaskFieldKind);

/** Section heading per field kind. */
export const FIELD_KIND_LABELS = {
  status: 'Status',
  priority: 'Priority',
  issueType: 'Issue type',
} as const satisfies Record<TaskFieldKind, string>;

/** Target preselected for a newly added rule row (the plain everyday value). */
export const DEFAULT_TARGET_BY_KIND = {
  status: TASK_STATUS.TODO,
  priority: TASK_PRIORITY.MEDIUM,
  issueType: TASK_ISSUE_TYPE.TASK,
} as const satisfies Record<TaskFieldKind, string>;

/** Canonical value → display label per field kind (select options, preview).
 *  Widened to `Record<string, string>` so preview code can index it with a
 *  resolved value whose literal type is the union across all three kinds. */
export const CANONICAL_LABELS_BY_KIND: Record<TaskFieldKind, Readonly<Record<string, string>>> = {
  status: TASK_STATUS_LABELS,
  priority: TASK_PRIORITY_LABELS,
  issueType: TASK_ISSUE_TYPE_LABELS,
};

/** A config with no rules for any kind — the editor's fallback initial value. */
export const EMPTY_FIELD_MAPPINGS: TaskFieldMappingConfig = {
  status: [],
  priority: [],
  issueType: [],
};

/** User-facing copy for the editor (labels, hints, notes, toast). */
export const FIELD_MAPPING_COPY = {
  TRIGGER: 'Field mapping',
  TITLE: 'Field mapping',
  SAVE: 'Save rules',
  PATTERN_LABEL: 'Pattern',
  TARGET_LABEL: 'Canonical value',
  PATTERN_PLACEHOLDER: 'e.g. done|merged',
  ADD_RULE: 'Add rule',
  REORDER_RULE: 'Drag to reorder rule',
  REMOVE_RULE: 'Remove rule',
  ORDER_HINT: 'Rules run top to bottom — the first pattern that matches wins.',
  EMPTY_SECTION: 'No rules — provider defaults apply.',
  KIND_TABS_LABEL: 'Mapping field',
  SAVED_TOAST_TITLE: 'Field mappings saved',
  SAVED_TOAST_DESCRIPTION:
    'The tasks feed may show values from the old rules for up to 60 s — use the tasks table’s refresh for the new rules right away.',
  SAVED_TOAST_ID: 'task-field-mappings-saved',
  LOAD_ERROR: 'Could not load the field mappings.',
  SAVE_ERROR: 'Could not save the field mappings.',
  PATTERN_TOO_LONG: `Pattern must be at most ${TASK_MAPPING_PATTERN_MAX} characters`,
  PATTERN_REQUIRED: 'Pattern is required',
  TARGET_INVALID: 'Choose a canonical value',
  TOO_MANY_RULES: `At most ${TASK_MAPPING_RULES_MAX} rules per field`,
} as const;

