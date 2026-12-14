import 'server-only';

/**
 * Race a promise against a deadline, rejecting with the caller's typed
 * error on expiry (the T27 agent-run deadline seam). The timer is always
 * cleared on settlement; the losing promise keeps the handlers
 * `Promise.race` attached, so a late rejection never goes unhandled.
 */
export async function withDeadline<T>(
  promise: Promise<T>,
  timeoutMs: number,
  makeError: () => Error
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(makeError()), timeoutMs);
  });
  try {
    return await Promise.race([promise, deadline]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}
