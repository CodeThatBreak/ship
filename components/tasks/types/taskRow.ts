import type { LiveTask } from '@/types/tasks';

/** A task plus its nesting depth, ready for the flat table. */
export type TaskTableRow = {
  task: LiveTask;
  depth: number;
  /** true when this task has children in the current result set */
  hasChildren: boolean;
};
