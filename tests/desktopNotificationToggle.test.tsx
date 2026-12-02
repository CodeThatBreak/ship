// @vitest-environment jsdom

import '@/tests/setupDom';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NODE_NOTIFICATION_PREFERENCE_KEY } from '@/components/flows/notifications/constants/nodeNotifications';
import {
  readNotificationPreference,
  writeNotificationPreference,
} from '@/components/flows/notifications/utils/notificationPreference';
import {
  readNotificationPermission,
  showDesktopNotification,
} from '@/components/flows/notifications/utils/desktopNotification';
import { useDesktopNotificationToggle } from '@/components/flows/notifications/hooks/useDesktopNotificationToggle';

type Permission = 'default' | 'denied' | 'granted';

/** Minimal stand-in for the browser Notification API (jsdom ships none). */
const installNotificationApi = (permission: Permission) => {
  const constructed: { title: string; options: NotificationOptions }[] = [];
  class FakeNotification {
    static permission: Permission = permission;
    static requestPermission = vi.fn(async () => permission);
    onclick: (() => void) | null = null;
    constructor(title: string, options: NotificationOptions = {}) {
      constructed.push({ title, options });
    }
    close = vi.fn();
  }
  vi.stubGlobal('Notification', FakeNotification);
  return { constructed, FakeNotification };
};

const ToggleProbe = () => {
  const { state, toggle } = useDesktopNotificationToggle();
  return (
    <button type="button" onClick={toggle}>
      {state}
    </button>
  );
};

const renderToggle = () => render(<ToggleProbe />);

/** Let the browser-store reads and the first render settle. */
const settle = () => act(async () => undefined);

beforeEach(() => {
  window.localStorage.clear();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('notification preference storage', () => {
  it('defaults to on when nothing is stored', () => {
    expect(readNotificationPreference()).toBe(true);
  });

  it('round-trips the explicit off value', () => {
    writeNotificationPreference(false);

    expect(window.localStorage.getItem(NODE_NOTIFICATION_PREFERENCE_KEY)).toBe('off');
    expect(readNotificationPreference()).toBe(false);
  });

  it('falls back to the default for an unrecognized stored value', () => {
    window.localStorage.setItem(NODE_NOTIFICATION_PREFERENCE_KEY, '{"legacy":true}');

    expect(readNotificationPreference()).toBe(true);
  });
});

describe('desktop notification bridge', () => {
  it('reports unsupported when the browser has no Notification API', () => {
    installNotificationApi('default');
    vi.stubGlobal('Notification', undefined);
    delete (window as { Notification?: unknown }).Notification;

    expect(readNotificationPermission()).toBe('unsupported');
  });

  it('refuses to construct a notification without granted permission', () => {
    const { constructed } = installNotificationApi('default');

    expect(showDesktopNotification({ title: 't', body: 'b', tag: 'x' })).toBe(false);
    expect(constructed).toHaveLength(0);
  });

  it('shows one notification when permission is granted', () => {
    const { constructed } = installNotificationApi('granted');

    expect(showDesktopNotification({ title: 'a11y_fix finished', body: 'done', tag: 'n1' })).toBe(
      true,
    );
    expect(constructed).toEqual([
      { title: 'a11y_fix finished', options: { body: 'done', tag: 'n1' } },
    ]);
  });
});

describe('useDesktopNotificationToggle', () => {
  it('starts in the permission prompt when opted in and unasked', async () => {
    installNotificationApi('default');
    renderToggle();
    await settle();

    expect(screen.getByRole('button')).toHaveTextContent('prompt');
  });

  it('requests permission on the first click instead of flipping the preference', async () => {
    const { FakeNotification } = installNotificationApi('default');
    const user = userEvent.setup();
    renderToggle();
    await settle();

    await user.click(screen.getByRole('button'));

    await waitFor(() => expect(FakeNotification.requestPermission).toHaveBeenCalledOnce());
    expect(readNotificationPreference()).toBe(true);
  });

  it('turns alerts off once they are on', async () => {
    installNotificationApi('granted');
    const user = userEvent.setup();
    renderToggle();
    await settle();
    expect(screen.getByRole('button')).toHaveTextContent('on');

    await user.click(screen.getByRole('button'));

    await waitFor(() => expect(screen.getByRole('button')).toHaveTextContent('off'));
    expect(readNotificationPreference()).toBe(false);
  });

  it('does not ask again when the browser already blocks the site', async () => {
    const { FakeNotification } = installNotificationApi('denied');
    const user = userEvent.setup();
    renderToggle();
    await settle();

    await user.click(screen.getByRole('button'));

    expect(FakeNotification.requestPermission).not.toHaveBeenCalled();
    expect(screen.getByRole('button')).toHaveTextContent('blocked');
  });

  it('stays in the prompt state when the user dismisses the dialog', async () => {
    class DismissedNotification {
      static permission: Permission = 'default';
      static requestPermission = vi.fn(async () => 'default' as Permission);
    }
    vi.stubGlobal('Notification', DismissedNotification);
    const user = userEvent.setup();
    renderToggle();
    await settle();

    await user.click(screen.getByRole('button'));

    await waitFor(() => expect(DismissedNotification.requestPermission).toHaveBeenCalledOnce());
    // nothing was granted, so alerts are not "on" — the bell offers to ask again
    expect(readNotificationPermission()).toBe('default');
    expect(screen.getByRole('button')).toHaveTextContent('prompt');
  });
});

