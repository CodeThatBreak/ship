/** Actions the tasks screen dispatches through its reducer. */
export const TASK_UI_ACTION = {
  FILTER_TOGGLED: 'filterToggled',
  FILTERS_CLEARED: 'filtersCleared',
  NARROWING_CLEARED: 'narrowingCleared',
  TEXT_INPUT_CHANGED: 'textInputChanged',
  TEXT_DEBOUNCED: 'textDebounced',
  BUILD_OPENED: 'buildOpened',
  BUILD_CLOSED: 'buildClosed',
  PARENT_TOGGLED: 'parentToggled',
  GROUP_BY_CHANGED: 'groupByChanged',
  GROUP_TOGGLED: 'groupToggled',
} as const;

/** Ids emitted by the tasks no-data screen's actions. */
export const TASKS_EMPTY_ACTION = {
  REFRESH: 'refresh',
  RESET: 'reset',
} as const;
