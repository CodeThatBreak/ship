import type { FeedEvent } from '../timeline';
import { fmtDuration } from '@/lib/format';

/**
 * eventTimingSuffix — the ` · Xs` suffix for feed rows whose event data
 * carries the backend's EventTiming contract (`durationMs` in `data`, set by
 * the emitter that completed the measured phase — e.g. a sandbox lifecycle
 * event). Empty string when the event carries no timing or an
 * unknown/null duration: the row renders exactly as before, never with a
 * fabricated "0s".
 */
export function eventTimingSuffix(ev: FeedEvent): string {
  const data = (ev.data ?? {}) as Record<string, unknown>;
  const ms = typeof data.durationMs === 'number' ? data.durationMs : null;
  if (ms == null) return '';
  const label = fmtDuration(ms);
  return label ? ` · ${label}` : '';
}
