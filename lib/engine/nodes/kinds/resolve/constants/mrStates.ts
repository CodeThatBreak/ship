import "server-only";

/**
 * The raw host CR states that end a resolution cycle (F-R13/F-R14 — the
 * MR-state gate): a merged or closed MR has nothing left to resolve, so the
 * run skips the agent (closed before) or the thread closes (closed mid-run).
 * `state` is a raw host string — gitlab normalizes `opened`; consumed only
 * through `isMrClosed`, never as a raw string comparison.
 */
export const MERGED_MR_STATES = ["merged", "closed"] as const;

export const isMrClosed = (state: string | null): boolean =>
  state != null && (MERGED_MR_STATES as readonly string[]).includes(state);
