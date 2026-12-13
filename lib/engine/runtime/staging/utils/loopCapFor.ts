import 'server-only';

import { LOOP_LIMITS } from '../constants/loopCap';

/** The stable ledger key of one loop edge within its target node's artifact. */
export const loopEdgeKey = (from: string, to: string): string => `${from}->${to}`;

/**
 * The iteration budget for one loop edge (T08): the edge's own
 * `maxIterations` override when it is a positive integer, else the
 * {@link LOOP_LIMITS} default. Pure — the caller persists the spent count.
 */
export const loopCapForEdge = (edge: { maxIterations?: number | null }): number => {
  const override = edge.maxIterations;
  if (override == null) return LOOP_LIMITS.MAX_ITERATIONS;
  if (!Number.isInteger(override) || override < 1) return LOOP_LIMITS.MAX_ITERATIONS;
  return override;
};
