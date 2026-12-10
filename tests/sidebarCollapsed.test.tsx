// @vitest-environment jsdom

import '@/tests/setupDom';
import { act, render, screen } from '@testing-library/react';
import { renderToString } from 'react-dom/server';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SIDEBAR } from '@/components/layout/constants/sidebar';
import { useSidebarCollapsed } from '@/components/layout/hooks/useSidebarCollapsed';
import {
  migrateSidebarCollapsedPreference,
  parseSidebarCollapsed,
  readSidebarCollapsed,
  subscribeSidebarCollapsed,
  writeSidebarCollapsed,
} from '@/components/layout/utils/sidebarCollapsed';

const clearSidebarCookie = () => {
  document.cookie = `${SIDEBAR.COOKIE_KEY}=; path=/; max-age=0`;
};

beforeEach(() => {
  window.localStorage.clear();
  clearSidebarCookie();
});

describe('parseSidebarCollapsed', () => {
  it('treats only the explicit true value as collapsed', () => {
    expect(parseSidebarCollapsed('true')).toBe(true);
    expect(parseSidebarCollapsed('false')).toBe(false);
    expect(parseSidebarCollapsed(null)).toBe(false);
    expect(parseSidebarCollapsed(undefined)).toBe(false);
    expect(parseSidebarCollapsed('{"legacy":true}')).toBe(false);
  });
});

describe('sidebar collapse storage', () => {
  it('defaults to expanded when nothing is stored', () => {
    expect(readSidebarCollapsed()).toBe(false);
  });

  it('falls back to the legacy localStorage value when no cookie exists', () => {
    window.localStorage.setItem(SIDEBAR.STORAGE_KEY, 'true');

    expect(readSidebarCollapsed()).toBe(true);
  });

  it('prefers the cookie over localStorage', () => {
    window.localStorage.setItem(SIDEBAR.STORAGE_KEY, 'true');
    writeSidebarCollapsed(false);

    expect(readSidebarCollapsed()).toBe(false);
  });

  it('writes both stores and notifies subscribers', () => {
    const listener = vi.fn();
    const unsubscribe = subscribeSidebarCollapsed(listener);

    writeSidebarCollapsed(true);

    expect(listener).toHaveBeenCalledOnce();
    expect(window.localStorage.getItem(SIDEBAR.STORAGE_KEY)).toBe('true');
    expect(document.cookie).toContain(`${SIDEBAR.COOKIE_KEY}=true`);
    expect(readSidebarCollapsed()).toBe(true);

    unsubscribe();
    writeSidebarCollapsed(false);
    expect(listener).toHaveBeenCalledOnce();
  });

  it('migrates a legacy localStorage preference into the cookie', () => {
    window.localStorage.setItem(SIDEBAR.STORAGE_KEY, 'true');

    migrateSidebarCollapsedPreference();

    expect(document.cookie).toContain(`${SIDEBAR.COOKIE_KEY}=true`);
  });

  it('does not overwrite an existing cookie during migration', () => {
    writeSidebarCollapsed(false);
    window.localStorage.setItem(SIDEBAR.STORAGE_KEY, 'true');

    migrateSidebarCollapsedPreference();

    expect(readSidebarCollapsed()).toBe(false);
  });
});

const SidebarProbe = ({ initialCollapsed = false }: { initialCollapsed?: boolean }) => {
  const { collapsed, toggle } = useSidebarCollapsed(initialCollapsed);
  return (
    <button type="button" onClick={toggle}>
      {String(collapsed)}
    </button>
  );
};

describe('useSidebarCollapsed', () => {
  it('renders the stored preference on the first client render, without waiting for an effect', () => {
    window.localStorage.setItem(SIDEBAR.STORAGE_KEY, 'true');

    render(<SidebarProbe />);

    expect(screen.getByRole('button')).toHaveTextContent('true');
  });

  it('server-renders the seeded value so SSR HTML and hydration agree', () => {
    // renderToString exercises the getServerSnapshot path a real SSR request
    // takes: the width classes in the HTML must already match the preference.
    const html = renderToString(<SidebarProbe initialCollapsed />);

    expect(html).toContain('true');
  });

  it('toggles and persists on click', async () => {
    const user = userEvent.setup();
    render(<SidebarProbe />);
    await act(async () => undefined);
    expect(screen.getByRole('button')).toHaveTextContent('false');

    await user.click(screen.getByRole('button'));

    expect(screen.getByRole('button')).toHaveTextContent('true');
    expect(readSidebarCollapsed()).toBe(true);
    expect(document.cookie).toContain(`${SIDEBAR.COOKIE_KEY}=true`);
  });
});
