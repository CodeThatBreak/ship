import type { LiveTask } from '@/types/tasks';
import type { TASK_UI_ACTION } from '../constants/taskUiActions';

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

export type TaskUiAction =
  | { type: typeof TASK_UI_ACTION.FILTER_TOGGLED; payload: { key: string; value: string } }
  | { type: typeof TASK_UI_ACTION.FILTERS_CLEARED }
  | { type: typeof TASK_UI_ACTION.NARROWING_CLEARED }
  | { type: typeof TASK_UI_ACTION.TEXT_INPUT_CHANGED; payload: { value: string } }
  | { type: typeof TASK_UI_ACTION.TEXT_DEBOUNCED; payload: { value: string } }
  | { type: typeof TASK_UI_ACTION.BUILD_OPENED; payload: { task: LiveTask } }
  | { type: typeof TASK_UI_ACTION.BUILD_CLOSED }
  | { type: typeof TASK_UI_ACTION.PARENT_TOGGLED; payload: { key: string } };
