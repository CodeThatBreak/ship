/**
 * Flow-domain status values (§2.7): every status literal the UI compares
 * against the flow engine's snapshot, in one named set. The engine's row
 * (`Node.status`, `BranchRow.status`, `FlowData.status`) is a free string on
 * the wire — this is the UI's closed vocabulary for it, grouped by the field
 * each value belongs to.
 *
 * Client-safe MIRROR (T36): the server source of truth is
 * `lib/db/constants/rowStatuses.ts` (mirroring the PG enums), but this
 * frontend module must not import `lib/` (server-only). The subsets below
 * must therefore equal the row sets — `FLOW_STATUSES` (flow), `NODE_STATUSES`
 * (node), `BRANCH_STATUSES` (branch `building`) — enforced by
 * `tests/architecture/vocabularyCoverage.test.ts`.
 *
 * - Flow-level: `active` — a flow that is not finished/archived.
 * - Node / branch build statuses: the run-state machine shared by nodes
 *   (`Node.status`, `PlanStepRow.subFlow.nodeStatus`) and MR branches
 *   (`BranchRow.status`).
 */
export const FLOW_STATUS = {
  PENDING: 'pending',
  RUNNING: 'running',
  AWAITING_APPROVAL: 'awaiting_approval',
  APPROVED: 'approved',
  DONE: 'done',
  FAILED: 'failed',
  /** node eligible but its event source hasn't delivered yet (wait_for) */
  WAITING: 'waiting',
  /** non-taken branches / skipped steps */
  SKIPPED: 'skipped',
  /** branch status only: the step build is running on the branch */
  BUILDING: 'building',
  /** flow status only: the flow is live */
  ACTIVE: 'active',
} as const;

export type FlowStatus = (typeof FLOW_STATUS)[keyof typeof FLOW_STATUS];

/** Client-safe mirror of the engine's per-node trigger vocabulary. The legacy
 *  `approval` start mode was removed by the node-trigger-approval split —
 *  approval is the independent `wait_for_approval` gate on the stored/editor
 *  shape (canonical parser: lib/engine/templates/nodeTrigger.ts). */
export const NODE_TRIGGER_TYPE = {
  AUTO: 'auto',
  MANUAL: 'manual',
  DEBOUNCED: 'debounced',
} as const;

export type NodeTriggerType = (typeof NODE_TRIGGER_TYPE)[keyof typeof NODE_TRIGGER_TYPE];

/**
 * The final statuses a finished node run can persist (the engine's
 * `RunOutcome.status`, §T5/F11). Derived from `FLOW_STATUS` — the values have
 * exactly one home; this is the closed vocabulary the engine's run outcomes
 * are checked against at compile time.
 */
export const NODE_RUN_STATUS = {
  AWAITING_APPROVAL: FLOW_STATUS.AWAITING_APPROVAL,
  DONE: FLOW_STATUS.DONE,
  FAILED: FLOW_STATUS.FAILED,
  /** the single non-terminal run status — the mid-run input hold: the running
   *  agent asked the developer something (the reply envelope); a chat answer
   *  re-claims through chatRefine (agent-converse-input-wait §3.3) */
  WAITING: FLOW_STATUS.WAITING,
} as const;

export type NodeRunStatus = (typeof NODE_RUN_STATUS)[keyof typeof NODE_RUN_STATUS];

/**
 * Flow-node action names (§2.7): the client's wire vocabulary for the flow
 * action route's dispatch (`app/api/flows/[id]/action/route.ts`).
 */
export const FLOW_ACTION = {
  UPDATE_PLAN_STEPS: 'update_plan_steps',
  SET_PLAN_STEP: 'set_plan_step',
  PIPELINE: 'pipeline',
  RESOLVE: 'resolve',
  REVIEW: 'review',
  RETRY: 'retry',
  CANCEL: 'cancel',
  RUN_NODE: 'run_node',
  /** Panel "Deploy" (preview): bring the node's sandbox up WITHOUT running
   *  it — status/verdict untouched (verify panel; the engine rejects
   *  unsupported kinds). */
  PREVIEW_SANDBOX: 'preview_sandbox',
  /** Panel "Stop preview": tear the preview sandbox down. */
  TEARDOWN_SANDBOX: 'teardown_sandbox',
  APPROVE_NODE: 'approve_node',
  SET_NODE_CONFIG: 'set_node_config',
  CHOOSE_NODE: 'choose_node',
  /** Diff fact refresh (Task 08): re-run the read-only diff capture under the
   *  node's current state — the panel offers it when the branch moved past
   *  the capture. */
  REFRESH_DIFF: 'refresh_diff',
  /** Panel "Open PR" (task 12): fire the declarative `create_change_request`
   *  verb directly — the same gateway-claimed action route the approval uses,
   *  without the approval hold. */
  CREATE_CHANGE_REQUEST: 'create_change_request',
  /** Panel "Retrigger pipeline" (task 17): press retry on the failed
   *  pipeline the gate recorded — the `retrigger_pipeline` verb through the
   *  same gateway-claimed panel-verb door. */
  RETRIGGER_PIPELINE: 'retrigger_pipeline',
  /** Flow-level "Mark finished" (flow-lifecycle plan §1.4): the stale-flow
   *  escape hatch — a human closes a flow whose work cannot settle (an
   *  abandoned listener, a held approval nobody will answer). Held nodes are
   *  cascade-cancelled and the flow is stamped done/failed. */
  FINISH: 'finish',
} as const;

export type FlowActionName = (typeof FLOW_ACTION)[keyof typeof FLOW_ACTION];

/**
 * The declarative effects config's client mirror of the engine's closed verb
 * vocabulary (`lib/engine/runtime/effects/constants/effectVerbs.ts`) — the
 * client never imports `lib/`. The declaration gates the engine's AUTOMATIC
 * `afterApproval` dispatch (task 10); a MANUAL panel verb needs no
 * declaration — the verb's own required-fact contract is the capability
 * (the panel shows the affordance from the fact the verb targets).
 */
export const DECLARED_EFFECTS = {
  CONFIG_KEY: 'effects',
  AFTER_APPROVAL: 'afterApproval',
  CREATE_CHANGE_REQUEST: 'create_change_request',
} as const;

/**
 * The node statuses the panel's direct verb affordances offer — the client
 * mirror of the engine's `panelVerb` transition row's from-set (`lib/engine/
 * runtime/transitions/constants/transitionTable.ts`): a live run still owns
 * its branch, so the affordance hides for every non-terminal status (the
 * engine's fence would skip the trigger anyway).
 */
export const PANEL_VERB_STATUSES: readonly FlowStatus[] = [FLOW_STATUS.DONE, FLOW_STATUS.APPROVED, FLOW_STATUS.FAILED];

/** Badge color per run status — the one statusVariant lookup the panels,
 *  graph nodes and plan header share. Unlisted statuses render muted
 *  (undefined) — `failed` intentionally carries only the `destructive`
 *  variant (callers pair it with `isFailedStatus`). */
export const STATUS_VARIANT: Partial<Record<FlowStatus, string>> = {
  [FLOW_STATUS.APPROVED]: 'bg-success/10 text-success',
  [FLOW_STATUS.DONE]: 'bg-success/10 text-success',
  [FLOW_STATUS.RUNNING]: 'bg-info/10 text-info',
  [FLOW_STATUS.BUILDING]: 'bg-info/10 text-info',
  [FLOW_STATUS.AWAITING_APPROVAL]: 'bg-warning/10 text-warning',
  /** same attention tone as awaiting_approval — a held node still needs the
   *  developer (input hold) or an event source (agent-converse-input-wait §3.8) */
  [FLOW_STATUS.WAITING]: 'bg-warning/10 text-warning',
};

/** The badge color for a status (muted when the status has no color). */
export function statusVariantOf(status: string): string | undefined {
  return STATUS_VARIANT[status as FlowStatus];
}

/** The node reached a terminal, accepted state (done or approved). */
export function isTerminalFlowStatus(status: string): boolean {
  return status === FLOW_STATUS.DONE || status === FLOW_STATUS.APPROVED;
}

/** Boolean component-pair helper: the failed badge variant, else undefined. */
export function isFailedStatus(status: string): boolean {
  return status === FLOW_STATUS.FAILED;
}
