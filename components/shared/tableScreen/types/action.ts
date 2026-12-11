import { TABLE_SCREEN_ACTION } from '../constants/action';

/**
 * Every user intent the table chrome (header, toolbar, filters, scroll
 * pagination, error toast) can dispatch — subcomponents only ever call
 * `onAction`, never a per-interaction callback. The row-click intent is the
 * only one tied to the row type, so it is split out of the chrome union.
 */
type SearchChangedAction = {
  type: typeof TABLE_SCREEN_ACTION.SEARCH_CHANGED;
  payload: { value: string };
};

type ViewChangedAction = {
  type: typeof TABLE_SCREEN_ACTION.VIEW_CHANGED;
  payload: { viewId: string };
};

type FilterToggledAction = {
  type: typeof TABLE_SCREEN_ACTION.FILTER_TOGGLED;
  payload: { groupId: string; optionId: string };
};

type FiltersClearedAction = {
  type: typeof TABLE_SCREEN_ACTION.FILTERS_CLEARED;
  payload: Record<string, never>;
};

type HeaderActionClickedAction = {
  type: typeof TABLE_SCREEN_ACTION.HEADER_ACTION_CLICKED;
  payload: { actionId: string };
};

type ToolbarActionClickedAction = {
  type: typeof TABLE_SCREEN_ACTION.TOOLBAR_ACTION_CLICKED;
  payload: { actionId: string };
};

type RefreshAction = {
  type: typeof TABLE_SCREEN_ACTION.REFRESH;
  payload: Record<string, never>;
};

type RetryAction = {
  type: typeof TABLE_SCREEN_ACTION.RETRY;
  payload: Record<string, never>;
};

type ReachedEndAction = {
  type: typeof TABLE_SCREEN_ACTION.REACHED_END;
  payload: Record<string, never>;
};

/** The ordered group-by selection changed (outermost level first), along
 *  with the "show empty groups" setting carried by the same panel. */
type GroupByChangedAction = {
  type: typeof TABLE_SCREEN_ACTION.GROUP_BY_CHANGED;
  payload: { groupIds: readonly string[]; showEmptyGroups?: boolean };
};

/** One group's expanded/collapsed state was toggled; `groupId` is the
 *  group's nesting path (see `buildGroupedNodes`), so the same value under
 *  different parents toggles independently. */
type GroupToggledAction = {
  type: typeof TABLE_SCREEN_ACTION.GROUP_TOGGLED;
  payload: { groupId: string; collapsed: boolean };
};

/** Table-chrome intents that carry no row — what the header, toolbar and
 *  layout dispatch. A screen's `onAction` accepts these plus the row intent. */
export type TableScreenChromeAction =
  | SearchChangedAction
  | ViewChangedAction
  | FilterToggledAction
  | FiltersClearedAction
  | HeaderActionClickedAction
  | ToolbarActionClickedAction
  | RefreshAction
  | RetryAction
  | ReachedEndAction
  | GroupByChangedAction
  | GroupToggledAction;

type RowClickedAction<TData> = {
  type: typeof TABLE_SCREEN_ACTION.ROW_CLICKED;
  payload: { row: TData };
};

/** Every intent a `TableScreen` dispatches through its single `onAction`. */
export type TableScreenAction<TData> = TableScreenChromeAction | RowClickedAction<TData>;
