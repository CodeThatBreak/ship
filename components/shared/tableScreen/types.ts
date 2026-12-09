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

/** Controlled search input in the screen header. */
export type TableScreenSearch = {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
};

/** The view switcher and the actions that ride with it in the toolbar. */
export type TableScreenToolbarConfig = {
  viewSwitcher?: {
    views: readonly TableViewOption[];
    activeViewId: string;
    onChange: (viewId: string) => void;
  };
  /** Meta text after the view switcher (e.g. a row count). */
  meta?: ReactNode;
  /** Filter dropdown sections; checked options become applied-filter chips. */
  filterGroups?: readonly TableFilterGroup[];
  /** Clears every filter group at once (the "Clear all" action on the chip band). */
  onClearFilters?: () => void;
  /** Extra icon actions in the toolbar's action cluster. */
  actions?: readonly TableToolbarAction[];
  /** Refresh icon action; shows a spinner while `refreshing`. */
  onRefresh?: () => void;
  refreshing?: boolean;
};

/** A failed load, rendered above the table with an optional retry. */
export type TableScreenError = {
  title?: ReactNode;
  message: ReactNode;
  onRetry?: () => void;
};
