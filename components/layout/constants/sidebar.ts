/** Sidebar shell values shared by the component and its collapse hook. */
export const SIDEBAR = {
  /** Expanded width. */
  WIDTH: 'w-60',
  /** Icon-only width: fits a 36px nav target with the section dividers. */
  WIDTH_COLLAPSED: 'w-14',
  /** localStorage key for the persisted collapse preference. */
  STORAGE_KEY: 'devflow:sidebar-collapsed',
} as const;
