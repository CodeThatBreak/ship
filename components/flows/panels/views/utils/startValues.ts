import type { Node } from "@/types/flow";
import { prefillStartContractValues } from "@/modules/startContract/utils";
import type { StartContractField } from "@/modules/startContract/types";

/** Trigger form prefill: node input wins, then flow start values, then defaults. */
export function prefillStartValues(
  node: Node,
  fields: StartContractField[],
  flowStartValues?: Record<string, unknown>,
): Record<string, unknown> {
  const nodeInput = node.input && typeof node.input === "object"
    ? { ...(node.input as Record<string, unknown>) }
    : {};
  delete nodeInput.prompt;
  delete nodeInput.model;
  return prefillStartContractValues(fields, { ...flowStartValues, ...nodeInput });
}

/** The read-only rendering of a published start value. */
export function fmtStartValue(v: unknown): string {
  if (typeof v === "string") return `"${v}"`;
  return JSON.stringify(v);
}
