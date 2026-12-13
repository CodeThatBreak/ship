import 'server-only';

import { z } from 'zod';

/**
 * The persisted loop-iteration ledger (T08): one record per loop edge,
 * carried as the `loop_iterations` artifact meta on the edge's TARGET node
 * (the VerifyProgressStore / GateProgressStore precedent for bounded-loop
 * budgets — durable per-instance state rides artifact meta, Zod-validated on
 * write and read). `iteration` is how many times the edge has re-entered its
 * cycle; `cap` is the budget that applied when the entry was last spent;
 * `exceeded` latches once the cap has fired the terminal fail, so re-drives
 * of the same advance stay idempotent (no duplicate fail, no duplicate event).
 */
export const LoopIterationEntrySchema = z.object({
  from: z.string(),
  to: z.string(),
  iteration: z.number().int().nonnegative(),
  cap: z.number().int().positive(),
  exceeded: z.boolean(),
});
export type LoopIterationEntry = z.infer<typeof LoopIterationEntrySchema>;

export const LoopIterationsSchema = z.object({
  edges: z.array(LoopIterationEntrySchema),
});
export type LoopIterations = z.infer<typeof LoopIterationsSchema>;

/** The verdict of one loop-edge re-entry attempt against its budget. */
export type LoopEnterVerdict =
  | { allowed: true; iteration: number }
  | { allowed: false; iteration: number; alreadyExceeded: boolean };
