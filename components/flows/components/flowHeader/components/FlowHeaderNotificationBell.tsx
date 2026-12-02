"use client";
import { Bell, BellOff, BellRing } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  NOTIFICATION_TOGGLE_COPY,
  NOTIFICATION_TOGGLE_STATE,
} from '@/components/flows/notifications/constants/nodeNotifications';
import { useDesktopNotificationToggle } from '@/components/flows/notifications/hooks/useDesktopNotificationToggle';
import { FLOW_HEADER_CLASSES } from '../constants/flowHeader';

/**
 * Header control for desktop alerts: one bell that shows whether finished
 * nodes will notify this browser, and is the click that grants permission on
 * first use (§2.8 — a blocked/unavailable state still renders, and says why).
 */
export default function FlowHeaderNotificationBell() {
  const { state, toggle } = useDesktopNotificationToggle();
  const copy = NOTIFICATION_TOGGLE_COPY[state];
  const unavailable = state === NOTIFICATION_TOGGLE_STATE.UNSUPPORTED;
  const muted =
    state === NOTIFICATION_TOGGLE_STATE.OFF || state === NOTIFICATION_TOGGLE_STATE.BLOCKED;
  const Icon = muted ? BellOff : state === NOTIFICATION_TOGGLE_STATE.ON ? BellRing : Bell;

  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      aria-label={copy.label}
      aria-pressed={state === NOTIFICATION_TOGGLE_STATE.ON}
      title={copy.title}
      disabled={unavailable}
      onClick={toggle}
      className={FLOW_HEADER_CLASSES.NOTIFICATION_BELL}
    >
      <Icon aria-hidden="true" className="size-3.5" />
    </Button>
  );
}
