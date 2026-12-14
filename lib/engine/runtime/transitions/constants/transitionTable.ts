import 'server-only';

import { NODE_STATUS } from '../../../constants/nodeStatus';
import type { TransitionRow } from '../types/transitions';

/**
 * The declared node transition table (target-architecture §2) — the ENTIRE
 * legal transition set. `TransitionAuthority` is its only executor: every
 * `nodes.status` / `attempt_id` write resolves a row here first, so an
 * undeclared from→to pair fails loudly instead of landing in the DB.
 *
 * Rules the rows encode:
 * - `attempt_id` is written only by claim-shaped rows (to-set `running`),
 *   cleared by every write that leaves `running`.
 * - Terminal writes carry the validated `output` in the same statement.
 */
export const TRANSITION_TABLE = {
  // ── claims: → running, each stamps a fresh attempt_id ────────────────────
  /** Engine auto/approval-triggered stage start on a pending node. */
  runFromPending: { from: [NODE_STATUS.PENDING], to: [NODE_STATUS.RUNNING], actor: 'trigger' },
  /** User retry of a failed node (recorded input re-run). */
  retry: { from: [NODE_STATUS.FAILED], to: [NODE_STATUS.RUNNING], actor: 'user' },
  /** Chat refine claim: any non-running conversable state may be claimed. */
  chatRefine: {
    from: [
      NODE_STATUS.PENDING,
      NODE_STATUS.AWAITING_APPROVAL,
      NODE_STATUS.FAILED,
      NODE_STATUS.DONE,
      NODE_STATUS.WAITING,
    ],
    to: [NODE_STATUS.RUNNING],
    actor: 'user',
  },
  /** A wait armed on `wait_for` fired (webhook delivery / timer elapsed). */
  resumeWait: { from: [NODE_STATUS.WAITING], to: [NODE_STATUS.RUNNING], actor: 'trigger' },
  /** Effect-driven rerun of the build's commit-fix agent: the bounded loop
   *  re-claims between attempts. From `approved` (the gate-on hold the loop
   *  handed back) AND from `done` (a gate-off build resting on its success
   *  terminal — the automatic MR creation fixes the push and re-claims,
   *  node-trigger-approval-split plan §4.3). */
  commitFix: {
    from: [NODE_STATUS.APPROVED, NODE_STATUS.DONE],
    to: [NODE_STATUS.RUNNING],
    actor: 'effect',
  },
  /** Manual panel re-run of a post-MR chain stage (pipeline gate / review),
   *  and the generic done-node panel re-run door (`runNodeManual` claims a
   *  done node through here — e.g. the verify panel's Redeploy). */
  manualStage: {
    from: [NODE_STATUS.PENDING, NODE_STATUS.FAILED, NODE_STATUS.DONE],
    to: [NODE_STATUS.RUNNING],
    actor: 'user',
  },
  /** Manual resolve run (Run button / API). */
  manualResolve: {
    from: [NODE_STATUS.PENDING, NODE_STATUS.FAILED, NODE_STATUS.DONE, NODE_STATUS.WAITING],
    to: [NODE_STATUS.RUNNING],
    actor: 'user',
  },
  /** Panel verb trigger (task 12 — the "Open PR" affordance): the finished
   *  run's terminal from-set IS the fence — a live run that still owns the
   *  branch (pending/running/waiting) loses atomically with the typed skip
   *  event. The verb never touches `nodes.status`, so the row's to-set
   *  mirrors its from-set and the caller stamps the read-back status (the
   *  chatRevert precedent); the verb's own mr_create journal carries the
   *  creation idempotency. */
  panelVerb: {
    from: [NODE_STATUS.DONE, NODE_STATUS.APPROVED, NODE_STATUS.FAILED],
    to: [NODE_STATUS.DONE, NODE_STATUS.APPROVED, NODE_STATUS.FAILED],
    actor: 'user',
  },

  // ── waits and branch resolution ──────────────────────────────────────────
  /** A node holds at `waiting` until its event source delivers (§6). */
  armWait: { from: [NODE_STATUS.PENDING], to: [NODE_STATUS.WAITING], actor: 'effect' },
  /** A finished debounced-comments listener re-arms its quiet window; the
   *  fresh `wait_until` rides the same statement as the status write. */
  rearmWait: { from: [NODE_STATUS.DONE], to: [NODE_STATUS.WAITING], actor: 'effect' },
  /** The running agent asked the developer something (the reply envelope):
   *  the run holds at `waiting` with no deadline until a chat answer
   *  re-claims it through chatRefine on the same agent session. */
  agentInputWait: { from: [NODE_STATUS.RUNNING], to: [NODE_STATUS.WAITING], actor: 'agent' },
  /** Branch not taken: an inactive edge's target with all edges resolved. */
  skipBranch: { from: [NODE_STATUS.PENDING], to: [NODE_STATUS.SKIPPED], actor: 'effect' },

  // ── approvals ────────────────────────────────────────────────────────────
  /** Generic approval of an awaiting node — the ONE approval action for every
   *  kind (node-trigger-approval-split plan §3.2). */
  approve: { from: [NODE_STATUS.AWAITING_APPROVAL], to: [NODE_STATUS.APPROVED], actor: 'user' },
  /** A decision's manual branch pick (choose action). */
  chooseBranch: { from: [NODE_STATUS.AWAITING_APPROVAL], to: [NODE_STATUS.APPROVED], actor: 'user' },
  /** MR creation failed: hand the approved step back to the developer. */
  mrHandback: { from: [NODE_STATUS.APPROVED], to: [NODE_STATUS.AWAITING_APPROVAL], actor: 'system' },
  /** MR creation failed on a gate-off build (or a job-less automatic creation
   *  the reconciler reverted): the build's terminal is a visible FAILURE —
   *  the Retry button, not an approval prompt (node-trigger-approval-split
   *  plan §4.3). Callers pick the from-status's row by node state. */
  mrFail: { from: [NODE_STATUS.APPROVED, NODE_STATUS.DONE], to: [NODE_STATUS.FAILED], actor: 'system' },
  /** A commit-fix attempt finished: the bounded loop re-claims from the
   *  terminal it restored. The call site selects the target by the flow's
   *  approval gate (the payload flag): `approved` when the gate is on, `done`
   *  when off — the row carries both so the authority stays the single
   *  writer. A genuinely failed fix run (or any terminal outside the
   *  from-set) is left untouched — the old unconditional `finally` overwrite
   *  is gone. */
  commitFixHandback: {
    from: [NODE_STATUS.RUNNING, NODE_STATUS.AWAITING_APPROVAL],
    to: [NODE_STATUS.APPROVED, NODE_STATUS.DONE],
    actor: 'effect',
  },

  // ── run outcomes (the defs' terminal door) ───────────────────────────────
  /** A finished run publishes its outcome: status + validated output in one
   * fenced statement (the step-04 contract seam validates `output`). */
  outcome: {
    from: [NODE_STATUS.RUNNING],
    to: [NODE_STATUS.AWAITING_APPROVAL, NODE_STATUS.DONE, NODE_STATUS.FAILED],
    actor: 'effect',
  },
  // ── failures ─────────────────────────────────────────────────────────────
  /** A stage's fire-and-forget run errored (bg catch / stage catch). T05:
   *  stays declared, but node-code callers (BgRunner, StageRunner) always
   *  fire it attempt-fenced with the run's held token — a superseded run's
   *  late failure maps to `RunSupersededError`, never a successor fail. */
  stageError: { from: [NODE_STATUS.RUNNING], to: [NODE_STATUS.FAILED], actor: 'system' },
  /** Step 08 (Invariant 10): the running agent reported its own failure
   *  (`report_failure` through the agent-tools endpoint, capability-gated by
   *  the attempt token). The agent's reason rides the typed
   *  `agent_reported_failure` event the service emits at the transition. */
  agentReportedFailure: { from: [NODE_STATUS.RUNNING], to: [NODE_STATUS.FAILED], actor: 'agent' },
  /** User cancel of an in-flight node. */
  cancel: {
    from: [NODE_STATUS.RUNNING, NODE_STATUS.WAITING, NODE_STATUS.AWAITING_APPROVAL],
    to: [NODE_STATUS.FAILED],
    actor: 'user',
  },
  /** Manual Mark-finished forced terminal for an approved node (T09): an
   *  `approved` node already passed its gate, so closing the flow lands it
   *  on the success terminal `done` instead of stranding it in a blocking
   *  status the heal pass would re-open the flow over. Finish-only — the
   *  generic `cancel` transition deliberately does NOT span `approved`. */
  finishApproved: { from: [NODE_STATUS.APPROVED], to: [NODE_STATUS.DONE], actor: 'user' },
  /** Reconciler: an orphaned run with nothing recoverable. */
  orphanFail: { from: [NODE_STATUS.RUNNING], to: [NODE_STATUS.FAILED], actor: 'reconcile' },
  /** Reconciler: recovery declined — fail so the user can retry. */
  recoverDeclined: { from: [NODE_STATUS.RUNNING], to: [NODE_STATUS.FAILED], actor: 'reconcile' },
  /** Loop iteration cap spent (T08, TR-07): the success-terminal source of a
   *  loop edge whose budget is exhausted fails deterministically (its cycle
   *  did not converge) instead of re-entering forever. The StageRunner emits
   *  the typed `loop_cap_exceeded` event beside this transition. */
  loopCapExceeded: {
    from: [NODE_STATUS.DONE, NODE_STATUS.APPROVED],
    to: [NODE_STATUS.FAILED],
    actor: 'system',
  },

  // ── resets ───────────────────────────────────────────────────────────────
  /** Loop re-entry: a success terminal or prior skip resets to pending. */
  loopReentry: {
    from: [NODE_STATUS.DONE, NODE_STATUS.APPROVED, NODE_STATUS.SKIPPED],
    to: [NODE_STATUS.PENDING],
    actor: 'effect',
  },
  /** Gate/review reset to pending once branch MRs exist (never mid-run). */
  gateReset: {
    from: [
      NODE_STATUS.WAITING,
      NODE_STATUS.AWAITING_APPROVAL,
      NODE_STATUS.APPROVED,
      NODE_STATUS.FAILED,
      NODE_STATUS.SKIPPED,
      NODE_STATUS.DONE,
    ],
    to: [NODE_STATUS.PENDING],
    actor: 'effect',
  },

  // ── reverts (failed run handed back to its pre-claim shape) ──────────────
  /** Plan retry with no recorded turn: revert to the chat-ready status. */
  planRetryRevert: {
    from: [NODE_STATUS.FAILED],
    to: [NODE_STATUS.PENDING, NODE_STATUS.AWAITING_APPROVAL],
    actor: 'user',
  },
  /** A chat turn that landed no outcome: revert to the pre-claim status
   *  (any conversable state the claim may have taken — including approved,
   *  the mid-build plan's chat-guard refusal path). */
  chatRevert: {
    from: [NODE_STATUS.RUNNING],
    to: [
      NODE_STATUS.PENDING,
      NODE_STATUS.AWAITING_APPROVAL,
      NODE_STATUS.APPROVED,
      NODE_STATUS.FAILED,
      NODE_STATUS.DONE,
      NODE_STATUS.WAITING,
    ],
    actor: 'user',
  },
} as const satisfies Record<string, TransitionRow>;
