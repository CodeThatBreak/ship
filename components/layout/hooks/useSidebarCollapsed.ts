'use client';

import { useCallback, useEffect, useState } from 'react';
import { SIDEBAR } from '../constants/sidebar';

/**
 * Collapse state for the workspace sidebar, persisted in localStorage.
 * Reads the stored preference after mount (SSR has no `window`), then keeps
 * it in sync on every toggle.
 */
export const useSidebarCollapsed = () => {
  const [collapsed, setCollapsed] = useState(false);

  useEffect(() => {
    setCollapsed(window.localStorage.getItem(SIDEBAR.STORAGE_KEY) === 'true');
  }, []);

  const toggle = useCallback(() => {
    setCollapsed(previous => {
      const next = !previous;
      window.localStorage.setItem(SIDEBAR.STORAGE_KEY, String(next));
      return next;
    });
  }, []);

  return { collapsed, toggle };
};
