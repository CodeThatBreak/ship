import 'server-only';

import { z } from 'zod';
import { jsonSchemaToZod } from '../../templates/jsonSchemaToZod';

/**
 * A declarative node's output contract (step 04 — nothing is published
 * unvalidated): a declared `output_schema` converts to Zod once at config
 * load; without one the contract is still "must be a JSON object" — but the
 * node only publishes `{}` when its command produced nothing (an
 * output-bearing command without a declared schema is an output-contract
 * violation).
 *
 * Shared by the script and verify kinds (extracted verbatim from the script
 * kind's `schema.ts`); the script kind re-exports it as
 * `scriptOutputContract` for its existing importers.
 */
export const outputSchemaContract = (outputSchema: unknown, label: string): z.ZodType<Record<string, unknown>> => {
  if (outputSchema && typeof outputSchema === 'object') {
    return jsonSchemaToZod(outputSchema, label);
  }
  return z.record(z.string(), z.unknown()) as unknown as z.ZodType<Record<string, unknown>>;
};
