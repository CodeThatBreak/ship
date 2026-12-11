/** User intents a `TableScreen` dispatches through its single `onAction` (see `types/action.ts`). */
export const TABLE_SCREEN_ACTION = {
  SEARCH_CHANGED: 'search-changed',
  VIEW_CHANGED: 'view-changed',
  FILTER_TOGGLED: 'filter-toggled',
  FILTERS_CLEARED: 'filters-cleared',
  HEADER_ACTION_CLICKED: 'header-action-clicked',
  TOOLBAR_ACTION_CLICKED: 'toolbar-action-clicked',
  REFRESH: 'refresh',
  RETRY: 'retry',
  ROW_CLICKED: 'row-clicked',
  REACHED_END: 'reached-end',
  GROUP_BY_CHANGED: 'group-by-changed',
  GROUP_TOGGLED: 'group-toggled',
} as const;
