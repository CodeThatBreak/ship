"use client";
import { useCallback, useSyncExternalStore } from "react";
import {
  NOTIFICATION_TOGGLE_ACTION,
  type NotificationToggleState,
} from "../constants/nodeNotifications";
import {
  readNotificationPermission,
  requestNotificationPermission,
  SERVER_NOTIFICATION_PERMISSION,
  subscribeNotificationPermission,
} from "../utils/desktopNotification";
import {
  readNotificationPreference,
  SERVER_NOTIFICATION_PREFERENCE,
  subscribeNotificationPreference,
  writeNotificationPreference,
} from "../utils/notificationPreference";
import { notificationToggleAction, notificationToggleState } from "../utils/nodeCompletion";

export type DesktopNotificationToggle = {
  state: NotificationToggleState;
  /** the stored preference, independent of what the browser allows */
  enabled: boolean;
  /** Ask for permission or flip the preference, per the current state. */
  toggle: () => void;
};

/**
 * The desktop-alert switch behind the flow header's bell: the stored
 * preference plus the browser's permission, reduced to the one state the bell
 * renders.
 *
 * Both values live outside React (localStorage, the Notification API), so both
 * are read through `useSyncExternalStore` rather than mirrored into state by an
 * effect (§2.6). The server snapshots are conservative — unsupported + the
 * opt-in default — so SSR markup and the first client render agree.
 */
export const useDesktopNotificationToggle = (): DesktopNotificationToggle => {
  const enabled = useSyncExternalStore(
    subscribeNotificationPreference,
    readNotificationPreference,
    () => SERVER_NOTIFICATION_PREFERENCE,
  );
  const permission = useSyncExternalStore(
    subscribeNotificationPermission,
    readNotificationPermission,
    () => SERVER_NOTIFICATION_PERMISSION,
  );
  const state = notificationToggleState(enabled, permission);

  const toggle = useCallback(() => {
    switch (notificationToggleAction(state)) {
      case NOTIFICATION_TOGGLE_ACTION.NONE:
        // unsupported / blocked: no click can change the browser's mind
        return;
      case NOTIFICATION_TOGGLE_ACTION.REQUEST_PERMISSION:
        // first run: the click is the gesture the browser requires
        void requestNotificationPermission();
        return;
      case NOTIFICATION_TOGGLE_ACTION.ENABLE:
        writeNotificationPreference(true);
        void requestNotificationPermission();
        return;
      case NOTIFICATION_TOGGLE_ACTION.DISABLE:
        writeNotificationPreference(false);
    }
  }, [state]);

  return { state, enabled, toggle };
};
