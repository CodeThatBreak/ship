import 'server-only';

import { z } from 'zod';

import { MERGED_MR_STATES } from '../resolve/constants/mrStates';

// ── input / output schemas ───────────────────────────────────────────────────
export const PipelineInput = z.object({
  /** named branch fact: watch its MR's pipeline */
  branchName: z.string().nullable().default(null),
  /** specific pipeline id to watch (defaults to the MR head pipeline) */
  pipelineId: z.number().int().positive().nullable().default(null),
  /** extra developer message for fix rides ({{dev.message}}) */
  message: z.string().nullable().default(null),
  /** verbatim prompt override (applied to fix runs) */
  prompt: z.string().nullable().default(null),
  /** prompt is the user-edited body only — append internal instructions at run time */
  promptIsBody: z.boolean().default(false),
  model: z.string().nullable().default(null),
});
export type PipelineInput = z.infer<typeof PipelineInput>;

export const PipelineOutput = z.object({
  /** the last pipeline the gate watched — null when none was ever seen (the
   *  deadline-timeout terminal publishes this fully-populated shape instead
   *  of the old bare `{}`; step 05) */
  pipelineId: z.number().nullable(),
  status: z.string(),
  fixes: z.number(),
  branchName: z.string().optional(),
  /** set on the deadline-timeout terminal */
  timedOut: z.boolean().optional(),
  /** any run with `max_fix_attempts: 0` — Watch Mode (pipeline-external-watch.md) */
  watchOnly: z.boolean().optional(),
  /** the G4 MR-state release: the raw host state the gate released on —
   *  `"merged"` or `"closed"` (pipeline-external-watch.md); absent on every
   *  other path. The vocabulary is the delivered resolve MR-state gate's
   *  (`MERGED_MR_STATES` — one vocabulary, no duplication). */
  mrState: z.enum(MERGED_MR_STATES).optional(),
});
export type PipelineOutput = z.infer<typeof PipelineOutput>;

/**
 * The gate's durable wait progress (step 05): the Zod mirror of
 * `types/gateProgress.ts` — every write and read of the `gate_progress`
 * artifact meta goes through this, so a corrupt blob can never silently
 * become an empty loop state.
 */
export const GateProgressSchema = z.object({
  watchedId: z.number().nullable(),
  lastSeen: z.string().nullable(),
  fixedIds: z.array(z.number()),
  triggerAttempted: z.boolean(),
  fixWaitStart: z.number().nullable(),
  manualPlays: z.record(z.string(), z.object({ plays: z.number(), warned: z.boolean() })),
  fixes: z.number(),
  deadlineAt: z.number().nullable(),
  /** owning gate episode (the node's claim attempt id); absent on blobs
   *  persisted before T16 — defaults null and is adopted by the resume */
  attemptId: z.string().nullable().default(null),
});

/**
 * The gate's `consumes` contract (step 04): the branch/pipeline facts the run
 * watches. The MR (and its head pipeline) resolve from flow state at run time
 * (`mrTargetResolver` + the GitLab host) — the materialized input carries the
 * optional overrides, so the contract is deliberately thin here.
 */
export const PipelineConsumes = z.object({
  branchName: z.string().nullable().optional(),
  pipelineId: z.number().int().positive().nullable().optional(),
});
