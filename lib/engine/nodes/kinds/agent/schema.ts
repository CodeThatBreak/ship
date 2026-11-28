import "server-only";

import { z } from "zod";
import { AGENT_OUTPUT_FORMAT } from "../../../constants/declarative";
import type { AgentDef } from "../../schemas/declarativeSchemas";
import { jsonSchemaToZod } from "../../../templates/jsonSchemaToZod";

/**
 * No declared input contract (§3): the run input is inherited from the
 * previous node's output — everything else reaches the prompt through the
 * flow-context variables. Loose: extra context fields (prompt refs, retries)
 * pass through unenforced.
 */
export const AgentRunInput = z.looseObject({
  model: z.string().nullish(),
  prompt: z.string().nullish(),
}) as z.ZodType<Record<string, unknown>>;

/**
 * The agent's REAL output contract (step 04 — nothing is published
 * unvalidated):
 *
 * - `output: markdown` → exactly `{markdown: string}` (the artifact contract).
 * - `output: json` with a declared `output_schema` → the authored JSON Schema
 *   converted to Zod.
 * - `output: json` without a schema → a JSON object of any shape — still a
 *   real contract (the response must BE an object), not a free pass.
 *
 * Unsupported/invalid JSON Schema is a loud load-time error on the template
 * (the step-04 risk rule) — never a silent pass-through.
 *
 * RUN-SCOPED, config-sourced: callers compile this from the EFFECTIVE merged
 * run config (catalog def ← app settings ← the flow instance's `nodes.config`
 * snapshot) — the def's constructor-time catalog contract is a def-addressed
 * fallback, never a run's validator. An instance-level `output`/`output_schema`
 * override re-contracts the run, so the SAME compiled contract must build the
 * prompt directive, validate the first response, shape the retry feedback,
 * and ride `applyOutcome`/the transition authority's terminal check. It is
 * compiled per run and NEVER written back onto the cached def — the
 * declarative def cache holds instances SHARED across flows, so mutating the
 * def would leak one flow's instance contract into every other flow.
 */
export const agentOutputContract = (def: AgentDef, label: string): z.ZodType<Record<string, unknown>> => {
  if (def.output !== AGENT_OUTPUT_FORMAT.JSON) {
    return z.object({ [AGENT_OUTPUT_FORMAT.MARKDOWN]: z.string() }) as unknown as z.ZodType<Record<string, unknown>>;
  }
  if (def.output_schema && typeof def.output_schema === "object") {
    return jsonSchemaToZod(def.output_schema, label);
  }
  return z.record(z.string(), z.unknown()) as unknown as z.ZodType<Record<string, unknown>>;
};
