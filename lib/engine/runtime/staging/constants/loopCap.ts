import 'server-only';

/**
 * The loop-edge iteration budget (T08): a loop edge whose `when` stays truthy
 * re-runs its cycle indefinitely — unbounded agent runs and spend, and the
 * flow never reaches a terminal (TR-07). Every loop-edge re-entry spends one
 * iteration of its per-edge budget; the budget is persisted by
 * {@link LoopIterationStore} and enforced by the StageRunner before the loop
 * join resets anything.
 *
 * The default bounds a full cycle (e.g. the SDLC template's
 * resolve → pipeline → review → resolve loop, each pass of which is several
 * agent runs) generously while keeping spend finite. Neighboring bounded
 * loops are budgeted the same way (job attempts, the commit-fix budget —
 * `JOB_LIMITS` / `MR_CREATE_DEFAULTS` in runtime/jobs/constants).
 *
 * A template edge may override the default with its own `maxIterations`
 * (carried on the flow's template-graph snapshot — the template-edge table
 * has no column for it yet; see TemplateEdgeSpec). Invalid overrides
 * (non-integer, < 1) fall back to this default.
 */
export const LOOP_LIMITS = {
  MAX_ITERATIONS: 10,
} as const;
