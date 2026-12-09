import type { LiveTask } from '@/types/tasks';

/** Everything the tasks screen keeps in its reducer. */
export type TaskUiState = {
  /** feed filters: TASK_FILTER key → selected value */
  filters: Record<string, string>;
  /** the search box's immediate value */
  textInput: string;
  /** the debounced search text that keys the feed query */
  text: string;
  /** the task whose build modal is open, if any */
  buildTarget: LiveTask | null;
  /** parent keys whose children are hidden */
  collapsedKeys: ReadonlySet<string>;
};

/** A task plus its nesting depth, ready for the flat table. */
export type TaskTableRow = {
  task: LiveTask;
  depth: number;
  /** true when this task has children in the current result set */
  hasChildren: boolean;
};
