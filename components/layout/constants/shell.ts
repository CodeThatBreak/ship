export const APP_SHELL = {
  PRODUCT_NAME: 'devFlow',
  /** Workspace routes rendered edge-to-edge (touching the sidebar) instead of
   *  the padded, max-width content column. See `WorkspaceMain`. */
  FULL_BLEED_ROUTES: ['/', '/flows', '/templates', '/settings/repositories'] as const,
} as const;
