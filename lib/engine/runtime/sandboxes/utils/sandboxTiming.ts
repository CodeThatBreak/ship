import 'server-only';

import type { EventTiming } from '../../../types/eventTiming';

/**
 * timingFields — pure helper that stamps the {@link EventTiming} contract onto
 * a sandbox lifecycle event's `data`: the phase start (an ISO string from the
 * parsed `SandboxRow`, or null on a legacy row), the phase end (the caller's
 * fresh Date), and the derived duration. Returns null `durationMs` — never 0
 * and never a fabricated phase — when the start stamp is absent or
 * unparseable, so the feed shows "unknown" rather than a wrong number.
 */
export function timingFields(startedAtIso: string | null, finishedAt: Date): EventTiming {
  const finishedAtIso = finishedAt.toISOString();
  if (!startedAtIso) {
    return { startedAt: null, finishedAt: finishedAtIso, durationMs: null };
  }
  const startedAt = new Date(startedAtIso).getTime();
  if (Number.isNaN(startedAt)) {
    return { startedAt: startedAtIso, finishedAt: finishedAtIso, durationMs: null };
  }
  return { startedAt: startedAtIso, finishedAt: finishedAtIso, durationMs: finishedAt.getTime() - startedAt };
}
