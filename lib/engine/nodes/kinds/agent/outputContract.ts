import "server-only";

import { AGENT_OUTPUT_FORMAT } from "../../../constants/declarative";
import type { AgentDef } from "../../schemas/declarativeSchemas";

/**
 * The addressable output fields for the configurator's Contract tab: a
 * json-output agent publishes its declared output schema; markdown is the
 * default artifact contract.
 *
 * A pure def→contract projection (no state, no lifecycle), which is why it
 * lives beside the def schema instead of on the node class.
 */
export const outputContractOf = (def: Pick<AgentDef, "output" | "output_schema">): unknown => {
  if (def.output === AGENT_OUTPUT_FORMAT.JSON && def.output_schema) return def.output_schema;

  return {
    type: "object",
    properties: {
      [AGENT_OUTPUT_FORMAT.MARKDOWN]: {
        type: "string",
        description: "Agent output, saved as an artifact",
      },
    },
    required: [AGENT_OUTPUT_FORMAT.MARKDOWN],
  };
};
