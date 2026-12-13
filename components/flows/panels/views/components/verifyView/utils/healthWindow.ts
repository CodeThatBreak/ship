/** The health wait's live window: open while the app container is booting or
 *  re-probing, closed by the ready/healthy/timeout/boot-failure markers. */
import type { FeedEvent } from '@/components/chat/timeline';
import { EVENT_CODE } from '@/constants/eventCodes';
import type { HealthWindow } from '../types/verifyRun';

const HEALTH_WINDOW_OPEN_CODES: ReadonlySet<string> = new Set([
  EVENT_CODE.SANDBOX_START_STARTED,
  EVENT_CODE.SANDBOX_RESTARTED_FOR_FIX,
]);
const HEALTH_WINDOW_CLOSE_CODES: ReadonlySet<string> = new Set([
  EVENT_CODE.SANDBOX_READY,
  EVENT_CODE.SANDBOX_HEALTHY_AFTER_FIX,
  EVENT_CODE.SANDBOX_HEALTH_TIMEOUT,
  EVENT_CODE.SANDBOX_BOOT_FAILED,
]);

/** `{ startedAt, deadlineAt }` while a health wait is in flight, else null.
 *  The window opens at the app-start phase (`sandbox.start_started`) or the
 *  fix loop's restart marker — whichever fired last — and closes at the
 *  ready/healthy/timeout/boot-failure markers; a close at or after the open
 *  means no wait is in flight. The deadline derives from the node's
 *  `health_timeout_ms` (the same budget the engine's `awaitHealthy`
 *  enforces). Code rows only — every marker involved is post-vocabulary. */
export const healthWindowOf = (nodeEvents: FeedEvent[], healthTimeoutMs: number): HealthWindow | null => {
  let openAt: string | null = null;
  let closedAt: string | null = null;
  for (const e of nodeEvents) {
    if (e.code == null) continue;
    if (HEALTH_WINDOW_OPEN_CODES.has(e.code)) openAt = e.createdAt;
    if (HEALTH_WINDOW_CLOSE_CODES.has(e.code)) closedAt = e.createdAt;
  }
  if (openAt == null) return null;
  if (closedAt != null && closedAt >= openAt) return null;
  return { startedAt: openAt, deadlineAt: Date.parse(openAt) + healthTimeoutMs };
};
