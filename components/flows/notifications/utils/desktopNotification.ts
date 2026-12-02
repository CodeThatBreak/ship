/**
 * Browser APIs behind desktop alerts: the Notification permission and the
 * alert surface itself. Both are plain functions over browser-owned values;
 * React reads the permission through `useSyncExternalStore` (§2.6).
 */
import { NODE_NOTIFICATION_PREFERENCE_DEFAULT } from '../constants/nodeNotifications';

/** Browser permission for desktop notifications; `unsupported` when the API is absent. */
export type NotificationPermissionState = NotificationPermission | 'unsupported';

/** The opt-in default, served before any client read — the server knows neither value. */
export const SERVER_NOTIFICATION_PREFERENCE = NODE_NOTIFICATION_PREFERENCE_DEFAULT;
export const SERVER_NOTIFICATION_PERMISSION: NotificationPermissionState = 'unsupported';

const hasNotificationApi = (): boolean =>
  typeof window !== 'undefined' && 'Notification' in window;

/** Listeners that re-read the permission after this tab prompts for it — the
 *  browser fires no event for a permission change, so the prompt is the only
 *  place a change can originate. */
const permissionListeners = new Set<() => void>();

/** Subscribe to permission changes caused by this tab's prompt (§2.6): the
 *  permission lives outside React, so it is read through `useSyncExternalStore`. */
export const subscribeNotificationPermission = (listener: () => void): (() => void) => {
  permissionListeners.add(listener);
  return () => {
    permissionListeners.delete(listener);
  };
};

/** The current permission, read from the browser; `unsupported` off the client. */
export const readNotificationPermission = (): NotificationPermissionState =>
  hasNotificationApi() ? Notification.permission : SERVER_NOTIFICATION_PERMISSION;

/**
 * Ask the browser for notification permission. Must be called from a user
 * gesture — browsers reject or ignore prompts raised without one. Resolves to
 * the resulting permission rather than throwing: a prompt the user dismisses
 * simply leaves the bell in its previous state.
 */
export const requestNotificationPermission = async (): Promise<NotificationPermissionState> => {
  if (!hasNotificationApi()) return SERVER_NOTIFICATION_PERMISSION;
  if (Notification.permission !== 'default') return Notification.permission;
  try {
    const granted = await Notification.requestPermission();
    for (const listener of permissionListeners) listener();
    return granted;
  } catch {
    return readNotificationPermission();
  }
};

/** True when the browser will actually surface an alert right now. */
export const canShowDesktopNotification = (): boolean =>
  readNotificationPermission() === 'granted';

/**
 * Show one desktop notification through the browser's own notification
 * surface — the same path Chrome uses for site alerts; no service worker
 * involved, so it only works while a DevFlow tab is open.
 *
 * Returns false when the browser won't show it (permission revoked after the
 * bell said yes), so callers can stay silent rather than throw mid-render.
 */
export const showDesktopNotification = (input: {
  title: string;
  body: string;
  tag: string;
}): boolean => {
  if (!canShowDesktopNotification()) return false;
  try {
    const notification = new Notification(input.title, {
      body: input.body,
      tag: input.tag,
    });
    notification.onclick = () => {
      window.focus();
      notification.close();
    };
    return true;
  } catch {
    // some browsers refuse construction outside a user-visible page
    return false;
  }
};
