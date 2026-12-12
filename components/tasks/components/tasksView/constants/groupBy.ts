/** The tasks table's group-by levels, outermost first in the picker. Each level buckets rows by the task's matching canonical field (`LiveTask.canonical*`). */
export const TASK_GROUP_BY = {
  STATUS: 'canonicalStatus',
  PRIORITY: 'canonicalPriority',
  ISSUE_TYPE: 'canonicalIssueType',
} as const;

export type TaskGroupBy = (typeof TASK_GROUP_BY)[keyof typeof TASK_GROUP_BY];

export function isTaskGroupBy(value: string): value is TaskGroupBy {
  return (Object.values(TASK_GROUP_BY) as string[]).includes(value);
}

/** Picker labels per group-by level. */
export const TASK_GROUP_BY_LABEL: Readonly<Record<TaskGroupBy, string>> = {
  [TASK_GROUP_BY.STATUS]: 'Status',
  [TASK_GROUP_BY.PRIORITY]: 'Priority',
  [TASK_GROUP_BY.ISSUE_TYPE]: 'Type',
};
