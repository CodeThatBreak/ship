/**
 * Canonical task-field vocabulary (`docs/canonical-task-fields-plan.md`).
 *
 * Client-safe: consumed by both the engine (mapping at fetch time) and the UI
 * (badge lookups, sorting, filtering). No `server-only`, no `lib/` imports.
 *
 * Verbatim-vs-canonical naming rule: plain `status` / `priority` / `issueType`
 * fields stay provider-verbatim in every layer (DB, `LiveTask`, `Task`, prompt
 * vars) — they are what the user's workflow speaks. Only `canonical*`-prefixed
 * fields carry these values. The `CanonicalTask*` union types make it a
 * compile error to feed a plain provider label where a canonical value is
 * expected.
 */

/** Canonical task statuses. */
export const TASK_STATUS = {
  TODO: 'todo',
  IN_PROGRESS: 'in_progress',
  IN_REVIEW: 'in_review',
  BLOCKED: 'blocked',
  DONE: 'done',
  CANCELLED: 'cancelled',
  UNKNOWN: 'unknown',
} as const;

export type CanonicalTaskStatus = (typeof TASK_STATUS)[keyof typeof TASK_STATUS];

/** Canonical task priorities. */
export const TASK_PRIORITY = {
  LOWEST: 'lowest',
  LOW: 'low',
  MEDIUM: 'medium',
  HIGH: 'high',
  HIGHEST: 'highest',
  UNKNOWN: 'unknown',
} as const;

export type CanonicalTaskPriority = (typeof TASK_PRIORITY)[keyof typeof TASK_PRIORITY];

/**
 * Sort order for canonical priorities — drives the priority meter's bar count
 * and any rank-based sorting, so the visual meter and the sort order can never
 * disagree (`unknown` sorts below every real priority).
 */
export const TASK_PRIORITY_RANK: Record<CanonicalTaskPriority, number> = {
  [TASK_PRIORITY.UNKNOWN]: 0,
  [TASK_PRIORITY.LOWEST]: 1,
  [TASK_PRIORITY.LOW]: 2,
  [TASK_PRIORITY.MEDIUM]: 3,
  [TASK_PRIORITY.HIGH]: 4,
  [TASK_PRIORITY.HIGHEST]: 5,
};

/** Canonical task issue types. */
export const TASK_ISSUE_TYPE = {
  BUG: 'bug',
  FEATURE: 'feature',
  STORY: 'story',
  TASK: 'task',
  EPIC: 'epic',
  SUBTASK: 'subtask',
  UNKNOWN: 'unknown',
} as const;

export type CanonicalTaskIssueType = (typeof TASK_ISSUE_TYPE)[keyof typeof TASK_ISSUE_TYPE];

/** Human-readable display labels per canonical status (pills, tooltips). */
export const TASK_STATUS_LABELS: Record<CanonicalTaskStatus, string> = {
  [TASK_STATUS.TODO]: 'To Do',
  [TASK_STATUS.IN_PROGRESS]: 'In progress',
  [TASK_STATUS.IN_REVIEW]: 'In review',
  [TASK_STATUS.BLOCKED]: 'Blocked',
  [TASK_STATUS.DONE]: 'Done',
  [TASK_STATUS.CANCELLED]: 'Cancelled',
  [TASK_STATUS.UNKNOWN]: 'Unknown',
};

/** Human-readable display labels per canonical priority. */
export const TASK_PRIORITY_LABELS: Record<CanonicalTaskPriority, string> = {
  [TASK_PRIORITY.LOWEST]: 'Lowest',
  [TASK_PRIORITY.LOW]: 'Low',
  [TASK_PRIORITY.MEDIUM]: 'Medium',
  [TASK_PRIORITY.HIGH]: 'High',
  [TASK_PRIORITY.HIGHEST]: 'Highest',
  [TASK_PRIORITY.UNKNOWN]: 'Unknown',
};

/** Human-readable display labels per canonical issue type. */
export const TASK_ISSUE_TYPE_LABELS: Record<CanonicalTaskIssueType, string> = {
  [TASK_ISSUE_TYPE.BUG]: 'Bug',
  [TASK_ISSUE_TYPE.FEATURE]: 'Feature',
  [TASK_ISSUE_TYPE.STORY]: 'Story',
  [TASK_ISSUE_TYPE.TASK]: 'Task',
  [TASK_ISSUE_TYPE.EPIC]: 'Epic',
  [TASK_ISSUE_TYPE.SUBTASK]: 'Subtask',
  [TASK_ISSUE_TYPE.UNKNOWN]: 'Unknown',
};

/** The three coarse buckets the Jira `statusCategory` filter speaks. */
export const TASK_BUCKETS = {
  TO_DO: 'To Do',
  IN_PROGRESS: 'In Progress',
  DONE: 'Done',
} as const;

export type CanonicalTaskBucket = (typeof TASK_BUCKETS)[keyof typeof TASK_BUCKETS];

/**
 * Projection from canonical status to the coarse filter bucket. The `unknown`
 * status is deliberately omitted: it is not queryable — a task with an
 * unmapped provider label cannot be expressed as one of the three JQL
 * categories, so it must never appear in bucket-derived filters.
 */
export const TASK_STATUS_BUCKET = {
  [TASK_STATUS.TODO]: TASK_BUCKETS.TO_DO,
  [TASK_STATUS.IN_PROGRESS]: TASK_BUCKETS.IN_PROGRESS,
  [TASK_STATUS.IN_REVIEW]: TASK_BUCKETS.IN_PROGRESS,
  [TASK_STATUS.BLOCKED]: TASK_BUCKETS.IN_PROGRESS,
  [TASK_STATUS.DONE]: TASK_BUCKETS.DONE,
  [TASK_STATUS.CANCELLED]: TASK_BUCKETS.DONE,
} as const satisfies Partial<Record<CanonicalTaskStatus, CanonicalTaskBucket>>;

/**
 * Issue types that branch off `feature/` rather than `bugfix/` — the
 * canonical replacement for the BranchNamer's old `/story|feature|task|epic/`
 * regex, so branch naming and the mapping vocabulary can never drift.
 */
export const FEATURE_BRANCH_ISSUE_TYPES: readonly CanonicalTaskIssueType[] = [
  TASK_ISSUE_TYPE.STORY,
  TASK_ISSUE_TYPE.FEATURE,
  TASK_ISSUE_TYPE.TASK,
  TASK_ISSUE_TYPE.EPIC,
];

/** Type guard for canonical bucket values (the Jira `statusCategory` filter vocabulary). */
export const isCanonicalTaskBucket = (value: string): value is CanonicalTaskBucket =>
  (Object.values(TASK_BUCKETS) as readonly string[]).includes(value);
