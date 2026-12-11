import type { ReactNode } from 'react';
import type { TableFilterGroup } from './components/toolbar/components/filter/types/filter';
import type { TableToolbarAction, TableViewOption } from './components/toolbar/types/toolbar';

/** Context handed to every column's `cellRenderer`, so a cell can render
 *  from the whole row — not just one field lifted into a closure. */
export type TableScreenCellContext<TData> = {
  /** The row this cell belongs to. */
  row: TData;
  /** Zero-based position of the row in `rows` (e.g. for row numbers). */
  rowIndex: number;
};

/**
 * One column of a `TableScreen`: a header and a cell renderer per row.
 * The generic table owns layout, states and scroll pagination; everything
 * row-specific lives here.
 */
export type TableScreenColumn<TData> = {
  /** Stable identity for React keys and skeleton rows. */
  id: string;
  header: ReactNode;
  /** Renders this column's cell for a row; receives the row (and its index). */
  cellRenderer: (context: TableScreenCellContext<TData>) => ReactNode;
  /** Extra classes for the header cell (layout, alignment, width). */
  headerClassName?: string;
  /** Extra classes for every body cell in this column. */
  cellClassName?: string;
  /**
   * Column width in px, applied as the header/body/skeleton cells' `width`
   * style. Set it here — once, on the column — so truncating cells
   * (`SummaryCell`) ellipsize against it instead of repeating max-widths
   * in every cell.
   */
  width?: number;
  /** Width utility for this column's loading skeleton (defaults to `w-24`). */
  skeletonClassName?: string;
};

/**
 * Controlled search input in the screen header. Pure display config: typing
 * dispatches `TABLE_SCREEN_ACTION.SEARCH_CHANGED` through `onAction`.
 */
export type TableScreenSearch = {
  value: string;
  placeholder?: string;
};

/**
 * The view switcher and the actions that ride with it in the toolbar. Pure
 * display config: every interaction dispatches through `onAction` — the
 * `show*` flags stand in for the callbacks that used to gate each control.
 */
export type TableScreenToolbarConfig = {
  viewSwitcher?: {
    views: readonly TableViewOption[];
    activeViewId: string;
  };
  /** Meta text after the view switcher (e.g. a row count). */
  meta?: ReactNode;
  /** Filter dropdown sections; checked options become applied-filter chips. */
  filterGroups?: readonly TableFilterGroup[];
  /** Shows the "Clear all" action on the chip band. */
  showClearFilters?: boolean;
  /** Extra icon actions in the toolbar's action cluster. */
  actions?: readonly TableToolbarAction[];
  /** Shows the refresh icon action; shows a spinner while `refreshing`. */
  showRefresh?: boolean;
  refreshing?: boolean;
};

/**
 * One field a table can be grouped by. Pure display/grouping config: the
 * table buckets rows by `getKey`, renders a collapsible header row per
 * bucket, and recurses into the next selected level underneath it.
 */
export type TableScreenGroupOption<TData> = {
  /** Stable identity, referenced by `TableScreenGrouping.selectedIds`. */
  id: string;
  /** Picker label (e.g. `Ticket`); also the fallback header prefix. */
  label: string;
  /** The bucket key for a row; `null`/`undefined`/blank lands in the
   *  trailing ungrouped bucket (`emptyLabel`). */
  getKey: (row: TData) => string | null | undefined;
  /** Header content for a bucket; defaults to the key (or `emptyLabel`).
   *  Receives every row in the bucket, so a label can summarize them
   *  (e.g. a ticket key plus its first row's summary). */
  getLabel?: (key: string, rows: readonly TData[]) => ReactNode;
  /** Header for the bucket of rows without a key. Defaults to `Ungrouped`. */
  emptyLabel?: ReactNode;
  /** Bucket order at this level; defaults to a natural, case-insensitive
   *  key sort with the ungrouped bucket last. */
  compareKeys?: (a: string, b: string) => number;
  /** Every known bucket key for this field (include `null` when rows may
   *  lack a value). Required for "Show empty groups": buckets with no rows
   *  in the current set still render, with a count of 0. */
  getAllKeys?: () => readonly (string | null)[];
};

/**
 * Controlled grouping state for a `TableScreen`: every groupable field, the
 * active nesting levels in outer-to-inner order (`[]` = flat), and the
 * collapsed group paths. Toggling a level in the toolbar picker dispatches
 * `TABLE_SCREEN_ACTION.GROUP_BY_CHANGED`; collapsing a header row dispatches
 * `GROUP_TOGGLED` — the caller owns the state, the table only renders it.
 */
export type TableScreenGrouping<TData> = {
  options: readonly TableScreenGroupOption<TData>[];
  /** Active option ids, outermost level first. */
  selectedIds: readonly string[];
  /** Collapsed group path ids (see `buildGroupedNodes`); omit = all expanded. */
  collapsedIds?: ReadonlySet<string> | readonly string[];
  /** Also render buckets from `getAllKeys` that hold no current rows. */
  showEmptyGroups?: boolean;
};

/** A failed load, surfaced as a toast; `retryable` adds its Retry action,
 *  which dispatches `TABLE_SCREEN_ACTION.RETRY` through `onAction`. */
export type TableScreenError = {
  title?: ReactNode;
  message: ReactNode;
  retryable?: boolean;
};
