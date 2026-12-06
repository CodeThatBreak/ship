/**
 * The condition/expression editor's constants: the ops table (the
 * editor-facing presentation of the grammar in `condition-grammar.ts`), the
 * autocomplete panel's geometry and the live-feedback debounce timings.
 */
import type { ConditionOp, ConditionRow } from "../conditionGrammar";
import type { Combinator, PreviewScope } from "./types";

/** The ops the builder offers — plain comparisons; the JSONata is compiled. */
export const CONDITION_OPS: readonly {
  value: ConditionOp;
  label: string;
  needsValue: boolean;
}[] = [
  { value: "eq", label: "is", needsValue: true },
  { value: "ne", label: "is not", needsValue: true },
  { value: "gt", label: ">", needsValue: true },
  { value: "lt", label: "<", needsValue: true },
  { value: "contains", label: "contains", needsValue: true },
  { value: "empty", label: "is empty", needsValue: false },
  { value: "notEmpty", label: "is not empty", needsValue: false },
];

/** op value → the trigger's display label (derived, so the two never drift).
 *  Base UI's SelectValue renders the raw value string without this map. */
export const CONDITION_OP_LABELS: Record<ConditionOp, string> =
  Object.fromEntries(CONDITION_OPS.map((o) => [o.value, o.label])) as Record<
    ConditionOp,
    string
  >;

/** The combinator select's labels (lookup table, not inline branches). */
export const COMBINATOR_LABELS: Record<Combinator, string> = {
  and: "all (AND)",
  or: "any (OR)",
};

/** The "no condition yet" line under the builder, per scope — delivery has
 *  its own meaning (an empty filter lets every delivery through). */
export const EMPTY_CONDITION_HINTS: Partial<Record<PreviewScope, string>> = {
  delivery: "No filter, so every delivery starts a flow. Add a condition to narrow it.",
};
export const DEFAULT_EMPTY_CONDITION_HINT =
  "No condition, so the flow always takes this path. Add one to gate it on the data.";

/** The raw-expression box's scope hint (what the expression may read). */
export const RAW_SCOPE_HINTS: Partial<Record<PreviewScope, string>> = {
  delivery: "Conditions can read payload.* and headers.",
};
export const DEFAULT_RAW_SCOPE_HINT =
  "Conditions can read the flow context: task.*, nodes.*, flow.*, repo.*.";

/** A fresh, still-empty row — the "Add condition" seed. Hoisted so the state
 *  seeds and array spreads share one stable reference (§2.5). */
export const EMPTY_ROW: ConditionRow = {
  path: "",
  op: "eq",
  value: "",
  valueKind: "string",
};

// ── the autocomplete panel's geometry ────────────────────────────────────────

/** The panel's fixed width (the w-80 the popover used to get). */
export const PANEL_WIDTH = 320;
/** The list's cap (the 14rem scroll cap + the panel's padding and border) —
 *  the flip-above decision needs the panel's worst-case height up front. */
export const PANEL_MAX_HEIGHT = 236;
/** The gap between the anchor field and the panel. */
export const PANEL_GAP = 4;
/** The breathing room the panel keeps from the viewport edges when clamping. */
export const VIEWPORT_MARGIN = 8;
/** How many paths the autocomplete shows at once. */
export const AUTOCOMPLETE_LIMIT = 8;

// ── live-feedback debounces (typing → server round trip / lint) ──────────────

export const PREVIEW_DEBOUNCE_MS = 400;
export const LINT_DEBOUNCE_MS = 300;

// ── field placeholders (the shared fallback copy) ────────────────────────────

export const RAW_EXPRESSION_PLACEHOLDER =
  "JSONata expression — e.g. nodes.build.output.mr_url != null";
