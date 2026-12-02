import {
  NODE_NOTIFICATION_PREFERENCE_DEFAULT,
  NODE_NOTIFICATION_PREFERENCE_KEY,
  NODE_NOTIFICATION_PREFERENCE_VALUE,
} from '../constants/nodeNotifications';

/** Coerce a stored string into the on/off preference. */
export const parseNotificationPreference = (raw: unknown): boolean => {
  if (raw === NODE_NOTIFICATION_PREFERENCE_VALUE.ON) return true;
  if (raw === NODE_NOTIFICATION_PREFERENCE_VALUE.OFF) return false;
  return NODE_NOTIFICATION_PREFERENCE_DEFAULT;
};

/** Value served before the client reads storage — the opt-in default. */
export const SERVER_NOTIFICATION_PREFERENCE = NODE_NOTIFICATION_PREFERENCE_DEFAULT;

/** Listeners that re-read the preference after this tab writes it. */
const preferenceListeners = new Set<() => void>();

/** The user's stored preference; the default when storage is empty or unreadable. */
export const readNotificationPreference = (): boolean => {
  if (typeof window === 'undefined') return SERVER_NOTIFICATION_PREFERENCE;
  try {
    return parseNotificationPreference(window.localStorage.getItem(NODE_NOTIFICATION_PREFERENCE_KEY));
  } catch {
    // storage unavailable (private mode, quota) — alerts stay at the default
    return NODE_NOTIFICATION_PREFERENCE_DEFAULT;
  }
};

/**
 * Persist the preference and wake subscribers. Storage failures are swallowed
 * on purpose: the switch still reflects this session, it just won't survive a
 * reload (a browser-only preference has nowhere else to live).
 */
export const writeNotificationPreference = (enabled: boolean): void => {
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(
        NODE_NOTIFICATION_PREFERENCE_KEY,
        enabled ? NODE_NOTIFICATION_PREFERENCE_VALUE.ON : NODE_NOTIFICATION_PREFERENCE_VALUE.OFF,
      );
    } catch {
      // session-only preference, see above
    }
  }
  for (const listener of preferenceListeners) listener();
};

/** Subscribe to preference writes (§2.6 — localStorage is an external store). */
export const subscribeNotificationPreference = (listener: () => void): (() => void) => {
  preferenceListeners.add(listener);
  return () => {
    preferenceListeners.delete(listener);
  };
};
