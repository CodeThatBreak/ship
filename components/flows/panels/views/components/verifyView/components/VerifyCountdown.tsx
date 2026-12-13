'use client';
import { useNowTick } from '../../../../hooks/useNowTick';
import { formatDurationOf } from '../utils/verifyTimeline';

const WARN_FRACTION = 0.2;

/** A deadline counting down live. `windowMs` is the bar's denominator (the
 *  configured budget); null = remaining text only. `label` names the clock —
 *  the run deadline ("timeout") and the health wait's budget ("health budget")
 *  are two clocks and both are shown while both are live. The 1s tick is a
 *  wall-clock sync (§2.6) — the deadline itself comes from persisted or
 *  event-derived state, so a reload keeps the same window. */
export function VerifyCountdown({
  deadlineAt,
  windowMs,
  label = 'timeout',
}: {
  deadlineAt: number;
  windowMs: number | null;
  label?: string;
}) {
  const now = useNowTick(true);

  const remainingMs = Math.max(deadlineAt - now, 0);
  const expired = remainingMs === 0;
  const fraction = windowMs != null && windowMs > 0 ? Math.min(remainingMs / windowMs, 1) : null;
  const low = fraction != null && (fraction < WARN_FRACTION || remainingMs < 30_000);
  const barTone = expired ? 'bg-destructive' : low ? 'bg-warning' : 'bg-info';

  return (
    <div className="flex items-center gap-2 text-[12px]" aria-live="off">
      <span className={`font-mono ${expired ? 'text-destructive' : low ? 'text-warning' : 'text-muted-foreground'}`}>
        {expired ? `${label} reached` : `${label} in ${formatDurationOf(Math.max(deadlineAt - now, 0))}`}
      </span>
      {fraction != null && (
        <span
          className="flex-1 h-1 rounded-full bg-muted overflow-hidden min-w-16"
          role="progressbar"
          aria-label={`Time remaining until the ${label}`}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(fraction * 100)}
        >
          <span className={`block h-full rounded-full ${barTone}`} style={{ width: `${Math.round(fraction * 100)}%` }} />
        </span>
      )}
    </div>
  );
}
