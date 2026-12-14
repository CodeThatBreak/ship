import 'server-only';

/**
 * T24 flow-list bounds: `FlowReadModel.list()` is a bounded, paginable
 * read ordered by `updatedAt` desc (backed by `idx_flows_updated_at`).
 * Callers that need a page pass `{ take, skip }`; `take` is clamped to
 * `MAX_TAKE` so no caller can reintroduce an unbounded scan.
 */
export const FLOW_LIST_LIMITS = {
  DEFAULT_TAKE: 100,
  MAX_TAKE: 500,
} as const;

export interface FlowListOptions {
  take?: number;
  skip?: number;
}

/** Clamp caller-supplied paging options into the bounded range. */
export const clampFlowListOptions = (opts?: FlowListOptions): { take: number; skip: number } => {
  const rawTake = opts?.take ?? FLOW_LIST_LIMITS.DEFAULT_TAKE;
  const take = Number.isFinite(rawTake)
    ? Math.min(Math.max(Math.trunc(rawTake), 1), FLOW_LIST_LIMITS.MAX_TAKE)
    : FLOW_LIST_LIMITS.DEFAULT_TAKE;
  const rawSkip = opts?.skip ?? 0;
  const skip = Number.isFinite(rawSkip) ? Math.max(Math.trunc(rawSkip), 0) : 0;
  return { take, skip };
};
