'use client';
import { useCallback, useReducer } from 'react';
import { TABLE_SCREEN_ACTION } from '@/components/shared/tableScreen/constants/action';
import type { TableScreenAction } from '@/components/shared/tableScreen/types/action';
import { useDebouncedCallback } from '@/hooks/useDebouncedCallback';
import { TEXT_DEBOUNCE_MS } from '../../../constants/tasks';
import { TASKS_EMPTY_ACTION, TASK_UI_ACTION } from '../constants/action';
import { INITIAL_TASKS_UI_STATE, tasksUiReducer } from '../reducer/tasksUiReducer';
import type { TaskUiAction } from '../types/action';
import type { TaskTableRow } from '../types';
import { useTasksViewQuery } from './useTasksViewQuery';

/**
 * State layer for the tasks screen: owns everything that is not fetching —
 * the reducer state (filters, debounced search, build target, collapsed
 * parents), the debounced-text timer, and the single `onAction` dispatch
 * every consumer (row actions, toolbar, overlay, and the table chrome)
 * goes through. It accepts both the tasks intents (dispatched straight to
 * the reducer) and the table intents it translates (search → debounced
 * text, filter toggles/clears, refresh/retry). The feed query is keyed by
 * the reducer's filters + text, so this hook composes
 * `useTasksViewQuery` itself; the screen derives rows and the error from
 * the feed it receives back here.
 */
export function useTasksViewState() {
  const [state, dispatch] = useReducer(tasksUiReducer, INITIAL_TASKS_UI_STATE);
  const { filters, textInput, text, buildTarget, collapsedKeys } = state;

  const { tasks, loading, refreshing, staleError, queryError, refreshError, forceRefresh } = useTasksViewQuery(
    filters,
    text
  );

  // debounced text filter: the input updates immediately, the query follows
  const { invoke: onDebouncedSearch } = useDebouncedCallback(
    (value: string) => dispatch({ type: TASK_UI_ACTION.TEXT_DEBOUNCED, payload: { value } }),
    TEXT_DEBOUNCE_MS
  );
  const onSearchChange = useCallback(
    (value: string) => {
      dispatch({ type: TASK_UI_ACTION.TEXT_INPUT_CHANGED, payload: { value } });
      onDebouncedSearch(value);
    },
    [onDebouncedSearch]
  );

  const onAction = useCallback(
    (action: TaskUiAction | TableScreenAction<TaskTableRow>) => {
      switch (action.type) {
        case TABLE_SCREEN_ACTION.SEARCH_CHANGED:
          onSearchChange(action.payload.value);
          return;
        case TABLE_SCREEN_ACTION.FILTER_TOGGLED:
          dispatch({
            type: TASK_UI_ACTION.FILTER_TOGGLED,
            payload: { key: action.payload.groupId, value: action.payload.optionId },
          });
          return;
        case TABLE_SCREEN_ACTION.FILTERS_CLEARED:
          dispatch({ type: TASK_UI_ACTION.FILTERS_CLEARED });
          return;
        case TABLE_SCREEN_ACTION.REFRESH:
        case TABLE_SCREEN_ACTION.RETRY:
          forceRefresh();
          return;
        // every tasks intent goes straight to the reducer
        case TASK_UI_ACTION.FILTER_TOGGLED:
        case TASK_UI_ACTION.FILTERS_CLEARED:
        case TASK_UI_ACTION.NARROWING_CLEARED:
        case TASK_UI_ACTION.TEXT_INPUT_CHANGED:
        case TASK_UI_ACTION.TEXT_DEBOUNCED:
        case TASK_UI_ACTION.BUILD_OPENED:
        case TASK_UI_ACTION.BUILD_CLOSED:
        case TASK_UI_ACTION.PARENT_TOGGLED:
          dispatch(action);
          return;
        default:
          return;
      }
    },
    [onSearchChange, forceRefresh]
  );

  /** The no-data screen's actions, translated onto the same dispatch:
   *  refresh force-refreshes the feed, reset clears the narrowing. */
  const onEmptyAction = useCallback(
    (actionId: string) => {
      switch (actionId) {
        case TASKS_EMPTY_ACTION.REFRESH:
          onAction({ type: TABLE_SCREEN_ACTION.REFRESH, payload: {} });
          break;
        case TASKS_EMPTY_ACTION.RESET:
          onAction({ type: TASK_UI_ACTION.NARROWING_CLEARED });
          break;
      }
    },
    [onAction]
  );

  return {
    tasks,
    loading,
    refreshing,
    staleError,
    queryError,
    refreshError,

    filters,
    textInput,
    text,
    buildTarget,
    collapsedKeys,

    onAction,
    onEmptyAction,
  };
}
