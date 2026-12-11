'use client';
import { useCallback, useReducer } from 'react';
import { TABLE_SCREEN_ACTION } from '@/components/shared/tableScreen/constants/action';
import type { TableScreenAction } from '@/components/shared/tableScreen/types/action';
import { useDebouncedCallback } from '@/hooks/useDebouncedCallback';
import { TEXT_DEBOUNCE_MS } from '../../../constants/tasks';
import { TASKS_EMPTY_ACTION, TASK_UI_ACTION } from '../constants/action';
import { isTaskGroupBy } from '../constants/groupBy';
import { INITIAL_TASKS_UI_STATE, tasksUiReducer } from '../reducer/tasksUiReducer';
import type { TaskUiAction } from '../types/action';
import type { TaskTableRow } from '../types';
import { useTasksViewQuery } from './useTasksViewQuery';

/**
 * State layer for the tasks screen: owns everything that is not fetching —
 * the reducer state (filters, debounced search, build target, collapsed
 * parents), the debounced-text timer, and the single `onAction` dispatch
 * every consumer (row actions, toolbar, overlay, table chrome, and the
 * no-data screen) goes through. It accepts the tasks intents (dispatched
 * straight to the reducer), the table intents it translates (search →
 * debounced text, filter toggles/clears, refresh/retry), and the no-data
 * screen's bare action ids (refresh → force-refresh, reset → clear the
 * narrowing). The feed query is keyed by
 * the reducer's filters + text, so this hook composes
 * `useTasksViewQuery` itself; the screen derives rows and the error from
 * the feed it receives back here.
 */
export function useTasksViewState() {
  const [state, dispatch] = useReducer(tasksUiReducer, INITIAL_TASKS_UI_STATE);
  const { filters, textInput, text, buildTarget, collapsedKeys, groupByIds, showEmptyGroups, collapsedGroupIds } =
    state;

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
    (action: TaskUiAction | TableScreenAction<TaskTableRow> | string) => {
      // the no-data screen dispatches bare action ids, not intent objects
      if (typeof action === 'string') {
        switch (action) {
          case TASKS_EMPTY_ACTION.REFRESH:
            forceRefresh();
            return;
          case TASKS_EMPTY_ACTION.RESET:
            dispatch({ type: TASK_UI_ACTION.NARROWING_CLEARED });
            return;
          default:
            return;
        }
      }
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
        case TABLE_SCREEN_ACTION.GROUP_BY_CHANGED:
          dispatch({
            type: TASK_UI_ACTION.GROUP_BY_CHANGED,
            payload: {
              groupByIds: action.payload.groupIds.filter(isTaskGroupBy),
              showEmptyGroups: action.payload.showEmptyGroups,
            },
          });
          return;
        case TABLE_SCREEN_ACTION.GROUP_TOGGLED:
          dispatch({
            type: TASK_UI_ACTION.GROUP_TOGGLED,
            payload: { groupId: action.payload.groupId, collapsed: action.payload.collapsed },
          });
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
        case TASK_UI_ACTION.GROUP_BY_CHANGED:
        case TASK_UI_ACTION.GROUP_TOGGLED:
          dispatch(action);
          return;
        default:
          return;
      }
    },
    [onSearchChange, forceRefresh]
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
    groupByIds,
    showEmptyGroups,
    collapsedGroupIds,

    onAction,
  };
}
