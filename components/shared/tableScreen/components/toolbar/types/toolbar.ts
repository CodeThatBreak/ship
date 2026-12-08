import type { ReactNode } from 'react';
import type { TableFilterGroup } from '../components/filter/types/filter';

/** One switchable table view (the Tabs triggers on the left). */
export type TableViewOption = {
  id: string;
  label: string;
};

/** One extra icon action in the toolbar's action cluster. */
export type TableToolbarAction = {
  id: string;
  /** Accessible name, also used as the tooltip. */
  label: string;
  icon: ReactNode;
  onClick: () => void;
  disabled?: boolean;
};

export type TableScreenToolbarProps = {
  /** The switchable table views, rendered as the Tabs' triggers; the active
   *  one is highlighted by the Tabs design. */
  views: readonly TableViewOption[];
  activeViewId: string;
  onViewChange: (viewId: string) => void;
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
