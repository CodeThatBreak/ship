import type { ReactNode } from 'react';

/** One selectable filter option inside the filter dropdown. */
export type TableFilterOption = {
  id: string;
  label: string;
  checked: boolean;
  /** Toggling is idempotent — checking and unchecking route here. */
  onToggle: () => void;
  /** Optional marker shown before the value in its chip (e.g. a color dot). */
  icon?: ReactNode;
};

/** A labelled group of filter options (one submenu of the dropdown). */
export type TableFilterGroup = {
  id: string;
  label: string;
  options: readonly TableFilterOption[];
};

/** One applied filter — a segmented chip: `group | is | value | remove`. */
export type AppliedTableFilter = {
  id: string;
  /** The source group; its options power the chip's edit menu. */
  group: TableFilterGroup;
  groupLabel: string;
  value: string;
  icon?: ReactNode;
  onRemove: () => void;
};
