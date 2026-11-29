import "server-only";

import { parseNodeTrigger } from "./nodeTrigger";
import type { LintProblem } from "@/types/templateLint";

/**
 * Validate a node trigger mapping against the FULL canonical contract
 * (node-trigger-approval-split plan §2) by delegating to the ONE authority —
 * `parseNodeTrigger` (`templates/nodeTrigger.ts`). Nothing is re-checked
 * here: every parser rejection — non-mapping input, unknown trigger type
 * (including the removed legacy `type: "approval"`), non-numeric `minutes`,
 * unknown `wait_for` in either spelling, non-boolean `wait_for_approval`,
 * and the rejected debounced + approval combination — becomes a
 * `{ where, message, nodeKey }` lint problem carrying the parser's own
 * message under the per-node context the other lint rules use. A nullish
 * trigger stays lint-clean (the parser treats an absent `type` as `auto`).
 */
export const lintNodeTrigger = (
  where: string,
  raw: unknown,
  problems: LintProblem[],
  nodeKey: string,
): void => {
  if (raw == null) return;
  try {
    parseNodeTrigger(raw);
  } catch (e: unknown) {
    problems.push({
      where,
      message: e instanceof Error ? e.message : String(e),
      nodeKey,
    });
  }
};
