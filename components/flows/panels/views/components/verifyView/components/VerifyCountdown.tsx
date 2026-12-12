'use client';
import { useEffect, useState } from 'react';

const WARN_FRACTION = 0.2;
const TICK_MS = 1000;

const formatRemaining = (ms: number): string => {
  const totalSeconds = Math.ceil(ms / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
};

/** The verify run's durable deadline, counting down live. `windowMs` is the
 *  configured `timeout_ms` (the bar's denominator); null = remaining text only.
 *  The 1s tick is a wall-clock sync (§2.6) — the deadline itself comes from the
 *  persisted progress artifact, so a reload keeps the same window. */
export function VerifyCountdown({ deadlineAt, windowMs }: { deadlineAt: number; windowMs: number | null }) {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), TICK_MS);
    return () => clearInterval(timer);
  }, []);

  const remainingMs = Math.max(deadlineAt - now, 0);
  const expired = remainingMs === 0;
  const fraction = windowMs != null && windowMs > 0 ? Math.min(remainingMs / windowMs, 1) : null;
  const low = fraction != null && (fraction < WARN_FRACTION || remainingMs < 30_000);
  const barTone = expired ? 'bg-destructive' : low ? 'bg-warning' : 'bg-info';

  return (
    <div className="flex items-center gap-2 text-[12px]" aria-live="off">
      <span className={`font-mono ${expired ? 'text-destructive' : low ? 'text-warning' : 'text-muted-foreground'}`}>
        {expired ? 'deadline reached' : `timeout in ${formatRemaining(remainingMs)}`}
      </span>
      {fraction != null && (
        <span
          className="flex-1 h-1 rounded-full bg-muted overflow-hidden min-w-16"
          role="progressbar"
          aria-label="Time remaining until the verify deadline"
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
