import { COUNTDOWN_STATE, LOW_TIME_THRESHOLD_MS, type CountdownState } from '../constants/countdown';

export type TimerPart = { value: string; unit: string };

const unitOf = (value: number, singular: string): string => {
  if (value === 1) return singular;
  return `${singular}s`;
};

/** Remaining time as digit and unit parts (04 minutes : 34 seconds). Hours
 *  replace seconds once the wait runs past an hour. */
export const timerPartsOf = (remainingMs: number): TimerPart[] => {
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

/** The countdown's urgency state for a remaining budget. */
export const countdownStateOf = (remainingMs: number): CountdownState => {
  if (remainingMs === 0) return COUNTDOWN_STATE.EXPIRED;
  if (remainingMs < LOW_TIME_THRESHOLD_MS) return COUNTDOWN_STATE.LOW;
  return COUNTDOWN_STATE.OK;
};

/** Screen-reader label for a countdown ("Run ends in 04 minutes 34 seconds"). */
export const countdownSpokenOf = (label: string, remainingMs: number): string => {
  if (remainingMs === 0) return `${label} ended`;
  const parts = timerPartsOf(remainingMs).map(part => `${part.value} ${part.unit}`);
  return `${label} ends in ${parts.join(' ')}`;
};
