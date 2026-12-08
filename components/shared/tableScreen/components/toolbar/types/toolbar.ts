import type { ReactNode } from 'react';
import type { TableScreenHeaderActionVariant } from '../../header/types/header';
import type { TableFilterGroup } from '../components/filter/types/filter';

/** How a toolbar action is presented: icon-only (default), or icon + text. */
export type TableToolbarActionVariant = TableScreenHeaderActionVariant;

/** One switchable table view (the Tabs triggers on the left). */
export type TableViewOption = {
  id: string;
  label: string;
};

/** The views a table can switch between and the active selection. */
export type TableViewSwitcher = {
  views: readonly TableViewOption[];
  activeViewId: string;
  onViewChange: (viewId: string) => void;
};

/** One extra icon action in the toolbar's action cluster. */
export type TableToolbarAction = {
  id: string;
  /** Accessible name, also used as the tooltip. */
  label: string;
  icon: ReactNode;
  onClick: () => void;
  disabled?: boolean;
  /** `icon` renders an icon-only button (default), `button` renders icon + text. */
  variant?: TableToolbarActionVariant;
};

export type TableScreenToolbarProps = {
  /** The switchable table views; omitted when the table has none. */
  viewSwitcher?: TableViewSwitcher;
  /** Meta text after the view switcher (e.g. a row count). */
  meta?: ReactNode;
  /** Filter dropdown sections — one nested submenu per group; the checked
   *  options become the applied-filter chips on the next line, and their
   *  count badges the filter icon. */
  filterGroups?: readonly TableFilterGroup[];
  /** Clears every filter group at once (the "Clear all" action on the chip band). */
  onClearFilters?: () => void;
  /** Extra icon actions rendered before filter and refresh. */
  actions?: readonly TableToolbarAction[];
  /** Refresh icon action; shows a spinner while `refreshing`. */
  onRefresh?: () => void;
  refreshing?: boolean;
};
