import type { EditorNode } from "../../../types";
import { contextFieldKeyOf } from "./contract/utils/startContract";

/**
 * The trigger + contract patch for a start-mode change in the Trigger tab
 * (node-trigger-approval-split plan §6.1):
 * - `wait_for` stays Auto-only — leaving auto drops the wait (and with it the
 *   event's enforced run-context field, plus the auto-published defaults);
 * - Debounced clears the approval gate — debounced + approval is rejected by
 *   the canonical parser (`lib/engine/templates/nodeTrigger.ts`).
 */
export function startModeChange(
  t: EditorNode["trigger"],
  next: string,
  contractFields: { key: string; default?: unknown }[],
): {
  trigger: EditorNode["trigger"];
  /** the stripped contract fields, or undefined when nothing changed */
  contract?: { key: string; default?: unknown }[];
} {
  const wait = next === "auto" ? t.wait_for : undefined;
  const droppingWait = wait === undefined && t.wait_for != null;
  const ctxKey = contextFieldKeyOf(t.wait_for);
  const stripped =
    droppingWait && ctxKey
      ? contractFields.filter((f) => f.key !== ctxKey)
      : contractFields;
  // defaults are an auto-trigger concern (auto publishes them) —
  // switching the type clears them
  const changed =
    stripped.some((f) => f.default !== undefined) || stripped !== contractFields;
  return {
    trigger: {
      ...t,
      type: next,
      wait_for: wait,
      wait_for_approval: next === "debounced" ? undefined : t.wait_for_approval,
    },
    ...(changed
      ? { contract: stripped.map((f) => ({ ...f, default: undefined })) }
      : {}),
  };
}
