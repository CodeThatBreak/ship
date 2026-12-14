import 'server-only';

import { z } from 'zod';

import { outputSchemaContract } from '../../shared/outputSchemaContract';

/**
 * No declared input contract — the engine seeds inherited upstream output and
 * `input_map` overlays it. Loose: extra context fields pass through
 * unenforced.
 */
export const VerifyRunInput = z.looseObject({
  branchName: z.string().optional(),
});
export type VerifyRunInput = z.infer<typeof VerifyRunInput>;

/**
 * The verify node's durable run progress (the GateProgressStore precedent):
 * persisted as the `VERIFY_PROGRESS_ARTIFACT` meta — every write and read of
 * the artifact goes through this, so a corrupt blob can never silently
 * become a fresh loop state.
 */
export const VerifyProgressSchema = z.object({
  /** provisioning = sandbox bring-up; verifying = the verify command runs;
   *  fixing = a fix run is in flight (persisted BEFORE it, beside the spent
   *  budget); health = the container is restarting + re-running its health
   *  wait after a fix run (the panel's step tracker reads the phase directly —
   *  no event-ordering inference) */
  phase: z.enum(['provisioning', 'verifying', 'fixing', 'health']),
  /** absolute epoch-ms deadline for the whole run; null until armed */
  deadlineAt: z.number().nullable(),
  /** the last lifecycle event line, surfaced on resume */
  lastEvent: z.string().nullable(),
  /** the fix budget already spent (the GateProgress `fixes` precedent) —
   *  persisted BEFORE each fix run so a restart mid-loop never re-spends it;
   *  null only in pre-Phase-4 artifacts, read as 0 */
  fixes: z.number().nullable().default(0),
});
export type VerifyProgress = z.infer<typeof VerifyProgressSchema>;

/**
 * The verify node's REAL output contract (nothing is published unvalidated):
 * the verdict, the sandbox it ran in, the sandbox's base URL at verify time,
 * and the report the verify command produced.
 */
export const VerifyOutputSchema = z.object({
  passed: z.boolean(),
  sandboxId: z.string(),
  baseUrl: z.string().nullable(),
  report: z.record(z.string(), z.unknown()),
});
export type VerifyOutput = z.infer<typeof VerifyOutputSchema>;

/**
 * The `report` field's contract: a declared `output_schema` converts through
 * the shared output-schema helper exactly like the script node's output;
 * undeclared, the report must still be a JSON object.
 */
export const verifyReportContract = (declared: unknown, label: string): z.ZodType<Record<string, unknown>> =>
  outputSchemaContract(declared, label);

// ── agent-mode verdict contract ──────────────────────────────────────────────

/** One observed problem the verification agent reports. `evidence` is HOW the
 *  agent knows — the sandbox tool call + result that grounds the claim. */
export const VerifyAgentFindingSchema = z.object({
  severity: z.enum(['blocker', 'major', 'minor', 'note']),
  area: z.string().min(1),
  description: z.string().min(1),
  evidence: z.string().min(1),
});
export type VerifyAgentFinding = z.infer<typeof VerifyAgentFindingSchema>;

/**
 * The agent-mode verification verdict — the verification agent's ENTIRE
 * response contract (engine-fixed; no author-authored response schema in v1).
 * `report` rides out under the same rule as command mode: the declared
 * `output_schema` governs it, the node validates it after extraction.
 */
export const VerifyAgentVerdictSchema = z.object({
  passed: z.boolean(),
  summary: z.string().min(1),
  findings: z.array(VerifyAgentFindingSchema).default([]),
  report: z.record(z.string(), z.unknown()).default({}),
});
export type VerifyAgentVerdict = z.infer<typeof VerifyAgentVerdictSchema>;

/** The schema-generated contract directive the verify_agent template's locked
 *  contract block carries — preview and run render the identical text (the
 *  plan/review precedent). */
export const VERIFY_AGENT_VERDICT_JSON_SCHEMA: unknown = z.toJSONSchema(VerifyAgentVerdictSchema);
