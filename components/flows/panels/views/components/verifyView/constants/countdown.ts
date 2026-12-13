/** Remaining-time threshold below which a deadline clock renders amber. */
export const LOW_TIME_THRESHOLD_MS = 30_000;

/** The countdown's urgency state, derived in `utils/timerParts.ts`. */
export const COUNTDOWN_STATE = {
  EXPIRED: 'expired',
  LOW: 'low',
  OK: 'ok',
} as const;
export type CountdownState = (typeof COUNTDOWN_STATE)[keyof typeof COUNTDOWN_STATE];

/** Digit and border tones per countdown state. */
export const COUNTDOWN_TONE: Record<CountdownState, { digit: string; border: string }> = {
  [COUNTDOWN_STATE.EXPIRED]: { digit: 'text-red-400', border: 'border-red-500/40' },
  [COUNTDOWN_STATE.LOW]: { digit: 'text-amber-400', border: 'border-amber-500/40' },
  [COUNTDOWN_STATE.OK]: { digit: 'text-white', border: 'border-neutral-800' },
};
