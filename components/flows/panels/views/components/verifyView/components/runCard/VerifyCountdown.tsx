'use client';
import { Timer, type LucideIcon } from 'lucide-react';
import { cn } from 'cn';
import { useNowTick } from '../../../../../hooks/useNowTick';
import { COUNTDOWN_STATE, COUNTDOWN_TONE } from '../../constants/countdown';
import { countdownSpokenOf, countdownStateOf, timerPartsOf, type TimerPart } from '../../utils/timerParts';

const TimerParts = ({ parts, digitClass }: { parts: TimerPart[]; digitClass: string }) => (
  <>
    {parts.map((part, index) => (
      <span key={part.unit} className="flex items-center gap-1 whitespace-nowrap">
        {index > 0 && (
          <span className="text-base leading-none text-neutral-500" aria-hidden="true">
            :
          </span>
        )}
        <span className={cn('text-lg leading-none font-semibold tabular-nums', digitClass)}>{part.value}</span>
        <span className="text-[10px] leading-none text-neutral-400">{part.unit}</span>
      </span>
    ))}
  </>
);

/** One deadline as a dark bordered box for a single row of clocks. The label
 *  segment (icon and clock name) sits behind a border divider. The timer
 *  segment shows digits with small unit words, all centered on the same
 *  middle line. The run deadline defaults to a timer icon; the health wait
 *  passes a heartbeat icon. The 1s tick is a wall-clock sync (§2.6); the
 *  deadline comes from persisted or event-derived state, so a reload keeps
 *  the same deadline. */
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
  const state = countdownStateOf(remainingMs);
  const tone = COUNTDOWN_TONE[state];
  const expired = state === COUNTDOWN_STATE.EXPIRED;
  const parts = expired ? [] : timerPartsOf(remainingMs);

  return (
    <div
      role="timer"
      aria-live="off"
      aria-label={countdownSpokenOf(label, remainingMs)}
      className={cn(
        'flex w-fit max-w-full shrink-0 items-stretch overflow-hidden rounded-2xl border bg-neutral-900 shadow-sm',
        tone.border
      )}
    >
      <span className="flex shrink-0 items-center gap-1.5 self-stretch border-r border-white/10 px-2.5 text-[12px] font-medium whitespace-nowrap text-neutral-300">
        <Icon size={14} className="shrink-0 text-neutral-400" aria-hidden="true" />
        {label}
      </span>
      <span className="flex min-w-0 flex-1 items-center justify-center gap-1 px-2.5 py-2">
        {expired ? (
          <span className="text-base font-medium text-red-400">Expired</span>
        ) : (
          <TimerParts parts={parts} digitClass={tone.digit} />
        )}
      </span>
    </div>
  );
}
