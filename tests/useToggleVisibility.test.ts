// @vitest-environment jsdom

import '@/tests/setupDom';
import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useToggleVisibility } from '@/hooks/useToggleVisibility';

describe('useToggleVisibility', () => {
  it('shows, hides, and toggles visibility', () => {
    const { result } = renderHook(() => useToggleVisibility());

    expect(result.current.isVisible).toBe(false);

    act(() => result.current.show());
    expect(result.current.isVisible).toBe(true);

    act(() => result.current.hide());
    expect(result.current.isVisible).toBe(false);

    act(() => result.current.toggle());
    expect(result.current.isVisible).toBe(true);
  });

  it('accepts an initial visible state', () => {
    const { result } = renderHook(() => useToggleVisibility(true));

    expect(result.current.isVisible).toBe(true);
  });
});
