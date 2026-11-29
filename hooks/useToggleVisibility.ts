'use client';

import { useCallback, useState } from 'react';

/** Shared visibility state with explicit show, hide, and toggle actions. */
export function useToggleVisibility(initialVisible = false) {
  const [isVisible, setIsVisible] = useState(initialVisible);

  const show = useCallback(() => setIsVisible(true), []);
  const hide = useCallback(() => setIsVisible(false), []);
  const toggle = useCallback(() => setIsVisible((visible) => !visible), []);

  return { isVisible, show, hide, toggle };
}
