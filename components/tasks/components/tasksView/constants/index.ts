import { NO_DATA_ACTION_VARIANT, type NoDataScreenAction } from '@/components/shared/NoDataScreen';
import { TASKS_EMPTY_ACTION } from './action';

/** Empty-table copy for the tasks screen when the feed itself loaded. */
export const TASKS_VIEW_EMPTY_MESSAGE = 'No tasks match the current filters.';

/** The no-data screen's refresh action (always offered). */
export const TASKS_EMPTY_REFRESH_ACTION: NoDataScreenAction = {
  id: TASKS_EMPTY_ACTION.REFRESH,
  label: 'Refresh',
  shortcut: ['R'],
};

/** The no-data screen's clear-filters action (offered only when narrowing). */
export const TASKS_EMPTY_RESET_ACTION: NoDataScreenAction = {
  id: TASKS_EMPTY_ACTION.RESET,
  label: 'Clear filters',
  variant: NO_DATA_ACTION_VARIANT.SECONDARY,
};

/** No-data actions when nothing narrows the feed: refresh only. */
export const TASKS_EMPTY_ACTIONS: readonly NoDataScreenAction[] = [TASKS_EMPTY_REFRESH_ACTION];

/** No-data actions when filters/search narrow the feed: refresh + clear. */
export const TASKS_EMPTY_NARROWED_ACTIONS: readonly NoDataScreenAction[] = [
  TASKS_EMPTY_REFRESH_ACTION,
  TASKS_EMPTY_RESET_ACTION,
];
