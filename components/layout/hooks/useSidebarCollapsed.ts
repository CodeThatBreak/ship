'use client';

import { useCallback, useEffect, useSyncExternalStore } from 'react';
import {
  migrateSidebarCollapsedPreference,
  readSidebarCollapsed,
  subscribeSidebarCollapsed,
  writeSidebarCollapsed,
} from '../utils/sidebarCollapsed';

/**
 * Collapse state for the workspace sidebar.
 *
 * The preference lives outside React (cookie + localStorage), so it is read
 * through `useSyncExternalStore` (§2.6) instead of being mirrored into state
 * by an effect after mount — that effect ran after the first paint, so a
 * collapsed sidebar rendered expanded and then shifted (animated, via the
 * width transition) once the effect fired.
 *
 * `initialCollapsed` is the value the server read from the cookie, so SSR
 * markup and the first client render agree and the correct width is in the
 * HTML itself. It defaults to expanded for callers rendered without a server
 * layout (tests, stories).
 */
export const useSidebarCollapsed = (initialCollapsed = false) => {
  const collapsed = useSyncExternalStore(subscribeSidebarCollapsed, readSidebarCollapsed, () => initialCollapsed);

  // One-time: copy a legacy localStorage-only preference into the cookie so
  // subsequent loads are rendered at the correct width by the server.
  useEffect(() => {
    migrateSidebarCollapsedPreference();
  }, []);

  const toggle = useCallback(() => {
    writeSidebarCollapsed(!readSidebarCollapsed());
  }, []);

  return { collapsed, toggle };
};
