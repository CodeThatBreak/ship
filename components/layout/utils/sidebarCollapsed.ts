import { SIDEBAR } from '../constants/sidebar';

/**
 * The sidebar collapse preference, which lives outside React in browser
 * storage. React reads it through `useSyncExternalStore` (§2.6) rather than
 * mirroring it into state with an effect — an effect only runs after the
 * first paint, so a stored `collapsed` would visibly shift the layout.
 *
 * Two stores hold the same value:
 * - the cookie, which the server can read, so SSR renders the correct width
 *   in the HTML itself (no flash even before hydration);
 * - localStorage, the original store, kept as a fallback for visitors whose
 *   preference predates the cookie. `migrateSidebarCollapsedPreference`
 *   copies it into the cookie on first load so later loads are server-rendered.
 */

/** Coerce a stored string into the collapsed flag; anything unrecognized is expanded. */
export const parseSidebarCollapsed = (raw: string | null | undefined): boolean => raw === 'true';

/** The cookie value, or `null` when the cookie is absent (vs. present-but-expanded). */
const readSidebarCollapsedCookie = (): string | null => {
  if (typeof window === 'undefined') return null;
  for (const pair of window.document.cookie.split(';')) {
    const [name, ...rest] = pair.split('=');
    if (name?.trim() === SIDEBAR.COOKIE_KEY) return rest.join('=').trim();
  }
  return null;
};

/** Listeners that re-read the preference after this tab writes it. */
const collapsedListeners = new Set<() => void>();

const notifyCollapsedListeners = (): void => {
  for (const listener of collapsedListeners) listener();
};

/** Write the cookie copy. A UI preference carries no secrets, so Lax + no Secure
 *  (the app is also served over plain http on a LAN). */
const writeSidebarCollapsedCookie = (collapsed: boolean): void => {
  window.document.cookie = `${SIDEBAR.COOKIE_KEY}=${collapsed}; path=/; max-age=${SIDEBAR.COOKIE_MAX_AGE_SECONDS}; samesite=lax`;
};

/**
 * The stored preference: cookie first, legacy localStorage second, expanded
 * when neither exists or storage is unreadable.
 */
export const readSidebarCollapsed = (): boolean => {
  if (typeof window === 'undefined') return false;
  const cookie = readSidebarCollapsedCookie();
  if (cookie !== null) return parseSidebarCollapsed(cookie);
  try {
    return parseSidebarCollapsed(window.localStorage.getItem(SIDEBAR.STORAGE_KEY));
  } catch {
    // storage unavailable (private mode, quota) — stay expanded
    return false;
  }
};

/**
 * Persist the preference to both stores and wake subscribers. Storage
 * failures are swallowed: the toggle still applies for this session via the
 * listener notification, it just won't survive a reload.
 */
export const writeSidebarCollapsed = (collapsed: boolean): void => {
  if (typeof window !== 'undefined') {
    try {
      writeSidebarCollapsedCookie(collapsed);
    } catch {
      // cookie refused — localStorage below still record the preference
    }
    try {
      window.localStorage.setItem(SIDEBAR.STORAGE_KEY, String(collapsed));
    } catch {
      // session-only preference, see above
    }
  }
  notifyCollapsedListeners();
};

/**
 * Copy a legacy localStorage-only preference into the cookie so the next load
 * renders at the correct width on the server. No-op when the cookie already
 * exists or there is no legacy value; never changes the rendered state.
 */
export const migrateSidebarCollapsedPreference = (): void => {
  if (typeof window === 'undefined') return;
  if (readSidebarCollapsedCookie() !== null) return;
  try {
    const raw = window.localStorage.getItem(SIDEBAR.STORAGE_KEY);
    if (raw === null) return;
    writeSidebarCollapsedCookie(parseSidebarCollapsed(raw));
  } catch {
    // storage unavailable — nothing to migrate
  }
};

/** Subscribe to preference writes (§2.6 — browser storage is an external store). */
export const subscribeSidebarCollapsed = (listener: () => void): (() => void) => {
  collapsedListeners.add(listener);
  return () => {
    collapsedListeners.delete(listener);
  };
};
