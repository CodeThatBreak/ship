/** Sidebar shell values shared by the component and its collapse hook. */
export const SIDEBAR = {
  /** Expanded width. */
  WIDTH: 'w-60',
  /** Icon-only width: fits a 36px nav target with the section dividers. */
  WIDTH_COLLAPSED: 'w-14',
  /** localStorage key for the persisted collapse preference (legacy store). */
  STORAGE_KEY: 'devflow:sidebar-collapsed',
  /**
   * Cookie key mirroring the preference so the server can render the correct
   * width on the first paint. localStorage is invisible to the server, so a
   * localStorage-only value can only be applied after hydration — the layout
   * shift this avoids. (Cookie names cannot contain `:`.)
   */
  COOKIE_KEY: 'devflow-sidebar-collapsed',
  /** Cookie lifetime for the collapse preference: one year, in seconds. */
  COOKIE_MAX_AGE_SECONDS: 60 * 60 * 24 * 365,
} as const;
