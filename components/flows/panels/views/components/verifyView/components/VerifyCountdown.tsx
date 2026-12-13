'use client';
import { Timer, type LucideIcon } from 'lucide-react';
import { useNowTick } from '../../../../hooks/useNowTick';

const LOW_TIME_THRESHOLD_MS = 30_000;

type TimerPart = { value: string; unit: string };

const unitOf = (value: number, singular: string): string => (value === 1 ? singular : `${singular}s`);

/** Remaining time as digit and unit parts (04 minutes : 34 seconds). Hours
 *  replace seconds once the wait runs past an hour. */
const timerPartsOf = (remainingMs: number): TimerPart[] => {
  const totalSeconds = Math.floor(remainingMs / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  if (hours > 0) {
    return [
      { value: String(hours), unit: unitOf(hours, 'hour') },
      { value: String(minutes).padStart(2, '0'), unit: unitOf(minutes, 'minute') },
    ];
  }
  if (minutes > 0) {
    return [
      { value: String(minutes).padStart(2, '0'), unit: unitOf(minutes, 'minute') },
      { value: String(seconds).padStart(2, '0'), unit: unitOf(seconds, 'second') },
    ];
  }
  return [{ value: String(seconds).padStart(2, '0'), unit: unitOf(seconds, 'second') }];
};

/** One deadline as a dark bordered box for a single row of clocks. The label
 *  segment (icon and clock name) sits behind a border divider. The divider
 *  stretches to the top and bottom edges of the box. The timer segment shows
 *  digits with small unit words, all centered on the same middle line. The
 *  run deadline defaults to a timer icon. The health wait passes a heartbeat
 *  icon. The 1s tick is a wall-clock sync (§2.6). The deadline comes from
 *  persisted or event-derived state, so a reload keeps the same deadline. */
export function VerifyCountdown({
  deadlineAt,
  label = 'Run',
  icon: Icon = Timer,
}: {
  deadlineAt: number;
  label?: string;
  icon?: LucideIcon;
}) {
  const now = useNowTick(true);

  const remainingMs = Math.max(deadlineAt - now, 0);
  const expired = remainingMs === 0;
  const low = !expired && remainingMs < LOW_TIME_THRESHOLD_MS;
  const parts = expired ? [] : timerPartsOf(remainingMs);
  const spoken = expired
    ? `${label} ended`
    : `${label} ends in ${parts.map(part => `${part.value} ${part.unit}`).join(' ')}`;

  const digitTone = expired ? 'text-red-400' : low ? 'text-amber-400' : 'text-white';

  return (
    <div
      role="timer"
      aria-live="off"
      aria-label={spoken}
      className={`flex w-fit max-w-full shrink-0 items-stretch overflow-hidden rounded-2xl border bg-neutral-900 shadow-sm ${
        expired ? 'border-red-500/40' : low ? 'border-amber-500/40' : 'border-neutral-800'
      }`}
    >
      <span className="flex shrink-0 items-center gap-1.5 self-stretch border-r border-white/10 px-2.5 text-[12px] font-medium whitespace-nowrap text-neutral-300">
        <Icon size={14} className="shrink-0 text-neutral-400" aria-hidden="true" />
        {label}
      </span>
      <span className="flex min-w-0 flex-1 items-center justify-center gap-1 px-2.5 py-2">
        {expired ? (
          <span className="text-base font-medium text-red-400">Expired</span>
        ) : (
          parts.map((part, index) => (
            <span key={part.unit} className="flex items-center gap-1 whitespace-nowrap">
              {index > 0 && (
                <span className="text-base leading-none text-neutral-500" aria-hidden="true">
                  :
                </span>
              )}
              <span className={`text-lg leading-none font-semibold tabular-nums ${digitTone}`}>{part.value}</span>
              <span className="text-[10px] leading-none text-neutral-400">{part.unit}</span>
            </span>
          ))
        )}
      </span>
    </div>
  );
}
