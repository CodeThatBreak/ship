import "server-only";

/** Trigger vocabularies shared by the template store, engine and editors.
 *  Closed value sets only — derived lists (e.g. TASK_TRIGGER_TYPES, which is
 *  computed from the task registry) stay with their consumer. */

/** Flow-level trigger types (webhook startups are always available — the
 *  inbound hook is provisioned for every template; the declared trigger only
 *  selects manual/schedule behavior). */
export const FLOW_TRIGGER_TYPES = ["manual", "schedule"] as const;
/** The task type assumed when a template's trigger declares none — the first
 *  registered provider kind ("none" when nothing registers). */
export const NO_TASK_TYPE = "none";
/** Per-node trigger types (debounced + wait_for wiring is engine-supported).
 *  The legacy `approval` start mode was removed by the node-trigger-approval
 *  split (node-trigger-approval-split-plan §2/§8): the start mode is
 *  auto | manual | debounced, and approval is the independent
 *  `wait_for_approval` gate. */
export const NODE_TRIGGER_TYPES = ["auto", "manual", "debounced"] as const;
/** The same vocabulary keyed for comparisons — code reads
 *  `NODE_TRIGGER_TYPE.AUTO`, never the literal. */
export const NODE_TRIGGER_TYPE = {
  AUTO: "auto",
  MANUAL: "manual",
  DEBOUNCED: "debounced",
} as const;
export type NodeTriggerType = (typeof NODE_TRIGGER_TYPE)[keyof typeof NODE_TRIGGER_TYPE];
/** wait_for event sources supported by the engine, host-neutral: "pipeline"
 * (the CI gate) and "comments" are the built-in gate + comment waits; webhook +
 * timer resume via the generic hook route / poller timers (Phase 4B). */
export const WAIT_FOR_SOURCES = ["pipeline", "comments", "webhook", "timer"] as const;
/** The same wait_for vocabulary keyed for comparisons — new code reads
 *  `WAIT_FOR.COMMENTS`, never the literal. `waitStore.ts` predates this and
 *  still carries the literals (rewrite it separately). */
export const WAIT_FOR = {
  PIPELINE: "pipeline",
  COMMENTS: "comments",
  WEBHOOK: "webhook",
  TIMER: "timer",
} as const;
export type WaitForSource = (typeof WAIT_FOR)[keyof typeof WAIT_FOR];
