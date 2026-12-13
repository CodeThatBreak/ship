import 'server-only';

import type { HostRetrySleep } from '../types/resolveEffects';
import { GitHostApiError, GitHostTimeoutError } from '../../../../ports/gitHostErrors';
import { HOST_RETRY_BASE_DELAY_MS, HOST_RETRY_EXTRA_ATTEMPTS, HOST_RETRY_MAX_DELAY_MS } from '../constants/hostRetry';

export const defaultSleep: HostRetrySleep = ms => new Promise(resolve => setTimeout(resolve, ms));

/** Retries transient host failures only: timeouts, 429s, 5xx. 401/403/404 and anything else is permanent.
 *  For IDEMPOTENT writes only (the thread-resolve PUT): a blind retry is safe
 *  there. Non-idempotent POSTs must use {@link isAmbiguousHostError} /
 *  {@link isRateLimitedHostError} classification instead (T18). */
export const isRetryableHostError = (e: unknown): boolean => {
  if (e instanceof GitHostTimeoutError) return true;
  if (e instanceof GitHostApiError) return e.httpStatus === 429 || e.httpStatus >= 500;
  return false;
};

/**
 * Ambiguous failures (T18): a timeout or 5xx on a POST may mean the host
 * already created the note and the response was lost. Blindly re-posting can
 * duplicate it — these must reconcile (list thread notes) before any re-post,
 * and never re-post within the same application when not found.
 */
export const isAmbiguousHostError = (e: unknown): boolean => {
  if (e instanceof GitHostTimeoutError) return true;
  if (e instanceof GitHostApiError) return e.httpStatus >= 500;
  return false;
};

/** 429: the host rejected the request before processing it (rate limit) — nothing landed, so a bounded re-post after backoff cannot duplicate (T18). */
export const isRateLimitedHostError = (e: unknown): boolean =>
  e instanceof GitHostApiError && e.httpStatus === 429;

/** The bounded backoff for one retry: the host's `retryAfterMs` hint wins, else exponential min(1s·2ⁿ, 8s). */
export const hostRetryBackoffMs = (e: unknown, attempt: number): number => {
  const retryAfter = e instanceof GitHostApiError ? e.retryAfterMs : undefined;
  return retryAfter ?? Math.min(HOST_RETRY_BASE_DELAY_MS * 2 ** attempt, HOST_RETRY_MAX_DELAY_MS);
};

/**
 * True for the permanent AUTH failures (401/403, F-R18): unfixable by retrying
 * — the run's outcome must fail with the token/scope copy instead of looping.
 * 404/locked stay plain permanence (F-R17).
 */
export const isAuthHostError = (e: unknown): boolean =>
  e instanceof GitHostApiError && (e.httpStatus === 401 || e.httpStatus === 403);

/**
 * ONE bounded retry wrapper per host call (G5): up to
 * {@link HOST_RETRY_EXTRA_ATTEMPTS} extra attempts with backoff via
 * {@link hostRetryBackoffMs}. IDEMPOTENT calls only (T18) — the resolve
 * kind's thread-resolve PUT; non-idempotent POSTs go through the
 * reconcile-aware path in `resolveEffects.ts`.
 */
export const withHostRetry = async <T>(fn: () => Promise<T>, sleep: HostRetrySleep = defaultSleep): Promise<T> => {
  for (let attempt = 0; ; attempt++) {
    try {
      return await fn();
    } catch (e) {
      if (attempt >= HOST_RETRY_EXTRA_ATTEMPTS || !isRetryableHostError(e)) throw e;
      await sleep(hostRetryBackoffMs(e, attempt));
    }
  }
};
