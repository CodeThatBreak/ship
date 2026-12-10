import { TASK_ASSIGNEE, TASK_FILTER } from '@/constants/tasks';
import { TASK_UI_ACTION } from '../constants/action';
import { TASK_GROUP_BY } from '../constants/groupBy';
import type { TaskUiAction } from '../types/action';
import type { TaskUiState } from '../types';

/** The assignee filter always has a value, so the feed has a defined default. */
const defaultFilters = (): Record<string, string> => ({ [TASK_FILTER.ASSIGNEE]: TASK_ASSIGNEE.ME });

export const INITIAL_TASKS_UI_STATE: TaskUiState = {
  filters: defaultFilters(),
  textInput: '',
  text: '',
  buildTarget: null,
  collapsedKeys: new Set(),
  // Grouping defaults to the canonical status bucket; the toolbar picker
  // can nest canonical priority / issue type underneath it (or clear it).
  groupByIds: [TASK_GROUP_BY.STATUS],
  showEmptyGroups: false,
  collapsedGroupIds: new Set(),
};

/** All tasks-screen state transitions: filters, debounced search and the build modal. */
export function tasksUiReducer(state: TaskUiState, action: TaskUiAction): TaskUiState {
  switch (action.type) {
    case TASK_UI_ACTION.FILTER_TOGGLED: {
      const { key, value } = action.payload;
      const filters = { ...state.filters };
      if (key === TASK_FILTER.ASSIGNEE) {
        // a single-choice group: selecting one always replaces the other
        filters[key] = value;
      } else if (filters[key] === value) {
        delete filters[key];
      } else {
        filters[key] = value;
      }
      return { ...state, filters };
    }

    case TASK_UI_ACTION.FILTERS_CLEARED:
      return { ...state, filters: defaultFilters() };

    case TASK_UI_ACTION.NARROWING_CLEARED:
      return { ...state, filters: defaultFilters(), textInput: '', text: '' };

    case TASK_UI_ACTION.TEXT_INPUT_CHANGED:
      return { ...state, textInput: action.payload.value };

    case TASK_UI_ACTION.TEXT_DEBOUNCED:
      return { ...state, text: action.payload.value };

    case TASK_UI_ACTION.BUILD_OPENED:
      return { ...state, buildTarget: action.payload.task };

    case TASK_UI_ACTION.BUILD_CLOSED:
      return { ...state, buildTarget: null };

    case TASK_UI_ACTION.PARENT_TOGGLED: {
      const collapsedKeys = new Set(state.collapsedKeys);
      if (collapsedKeys.has(action.payload.key)) collapsedKeys.delete(action.payload.key);
      else collapsedKeys.add(action.payload.key);
      return { ...state, collapsedKeys };
    }

    case TASK_UI_ACTION.GROUP_BY_CHANGED:
      return {
        ...state,
        groupByIds: action.payload.groupByIds,
        showEmptyGroups: action.payload.showEmptyGroups ?? state.showEmptyGroups,
        // Group path ids embed the level order, so a new selection starts
        // fully expanded rather than inheriting stale collapses.
        collapsedGroupIds: new Set(),
      };

    case TASK_UI_ACTION.GROUP_TOGGLED: {
      const collapsedGroupIds = new Set(state.collapsedGroupIds);
      if (action.payload.collapsed) collapsedGroupIds.add(action.payload.groupId);
      else collapsedGroupIds.delete(action.payload.groupId);
      return { ...state, collapsedGroupIds };
    }

    default:
      return state;
  }
}
