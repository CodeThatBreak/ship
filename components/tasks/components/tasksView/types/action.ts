import type { LiveTask } from '@/types/tasks';
import { TASK_UI_ACTION } from '../constants/action';
import type { TaskGroupBy } from '../constants/groupBy';

/** Every user intent the tasks screen can dispatch — consumers (columns, toolbar, overlay) only ever call `onAction`. */
type FilterToggledAction = {
  type: typeof TASK_UI_ACTION.FILTER_TOGGLED;
  payload: { key: string; value: string };
};

type FiltersClearedAction = {
  type: typeof TASK_UI_ACTION.FILTERS_CLEARED;
};

type NarrowingClearedAction = {
  type: typeof TASK_UI_ACTION.NARROWING_CLEARED;
};

type TextInputChangedAction = {
  type: typeof TASK_UI_ACTION.TEXT_INPUT_CHANGED;
  payload: { value: string };
};

type TextDebouncedAction = {
  type: typeof TASK_UI_ACTION.TEXT_DEBOUNCED;
  payload: { value: string };
};

type BuildOpenedAction = {
  type: typeof TASK_UI_ACTION.BUILD_OPENED;
  payload: { task: LiveTask };
};

type BuildClosedAction = {
  type: typeof TASK_UI_ACTION.BUILD_CLOSED;
};

type ParentToggledAction = {
  type: typeof TASK_UI_ACTION.PARENT_TOGGLED;
  payload: { key: string };
};

type GroupByChangedAction = {
  type: typeof TASK_UI_ACTION.GROUP_BY_CHANGED;
  payload: { groupByIds: readonly TaskGroupBy[]; showEmptyGroups?: boolean };
};

type GroupToggledAction = {
  type: typeof TASK_UI_ACTION.GROUP_TOGGLED;
  payload: { groupId: string; collapsed: boolean };
};

export type TaskUiAction =
  | FilterToggledAction
  | FiltersClearedAction
  | NarrowingClearedAction
  | TextInputChangedAction
  | TextDebouncedAction
  | BuildOpenedAction
  | BuildClosedAction
  | ParentToggledAction
  | GroupByChangedAction
  | GroupToggledAction;

