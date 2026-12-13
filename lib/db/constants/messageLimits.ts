import 'server-only';

/**
 * T24 message-list bounds: `MessageStore.listMessages` returns the most
 * recent `DEFAULT_LIMIT` messages of a flow (chronological order
 * preserved); callers may pass a smaller/larger explicit limit, clamped
 * to `MAX_LIMIT`.
 */
export const MESSAGE_LIST_LIMITS = {
  DEFAULT_LIMIT: 500,
  MAX_LIMIT: 2000,
} as const;

/** Clamp a caller-supplied limit into the bounded range. */
export const clampMessageLimit = (limit?: number): number => {
  if (limit === undefined || !Number.isFinite(limit)) return MESSAGE_LIST_LIMITS.DEFAULT_LIMIT;
  return Math.min(Math.max(Math.trunc(limit), 1), MESSAGE_LIST_LIMITS.MAX_LIMIT);
};
