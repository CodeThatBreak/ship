import 'server-only';

import { NODE_STATUS, type EngineNodeStatus } from '../../../constants/nodeStatus';
import { JOB_STATUS, type JobStatus } from '../../jobs/constants/jobVocabulary';
import { RECENTLY_SETTLED_SECONDS } from '../../reconcile/constants/recencyWindow';

/**
 * The node statuses that keep a flow from completing (flow-lifecycle plan,
 * locked decision 1 — completion is quiescence, and it is reversible). A node
 * resting in one of these is work in flight: `running` is a live stage,
 * `waiting` holds an armed wait (timer/webhook/comment debounce), and
 * `awaiting_approval`/`approved` hold for the developer or the MR chain.
 *
 * `pending` does NOT block by status alone — a dormant node is runnable
 * later via RUN_NODE, and the run's claim re-opens the flow through the
 * transition authority's choke point (§1.2). T07 makes one slice honest
 * conditionally: a STARTABLE `pending` node (auto / debounced-comments)
 * whose join is already satisfied blocks completion through the authority's
 * injected pending check, because that node is work the engine can start
 * right now (its advance was lost) — completing around it would mark the
 * flow `done` with a node that never ran, indistinguishable from a real
 * completion. A manual `pending` (incl. manual-entry templates) and a
 * join-unsatisfied `pending` stay dormant and non-blocking.
 * `done`/`skipped` are settled terminals.
 *
 * A resting `failed` node blocks on purpose (decision 2): a failed node is
 * actionable — Retry re-runs the agent on the flow's worktree, and the startup
 * sweeper removes the worktrees of non-`active` flows — so auto-completing a
 * failed flow would point Retry at a deleted checkout. Loop flows keep an
 * armed `waiting` node (`rearmWait`), so a listening flow is never quiescent:
 * E-R3's "the flow stays active" is preserved structurally, not by
 * special-casing.
 */
export const QUIESCENCE_BLOCKING_NODE_STATUSES: readonly EngineNodeStatus[] = [
  NODE_STATUS.RUNNING,
  NODE_STATUS.WAITING,
  NODE_STATUS.AWAITING_APPROVAL,
  NODE_STATUS.APPROVED,
  NODE_STATUS.FAILED,
];

/** The `jobs.status` values that count as work in flight for the quiescence fence (INV-F2). */
export const LIVE_JOB_STATUSES: readonly JobStatus[] = [JOB_STATUS.QUEUED, JOB_STATUS.CLAIMED];

/**
 * The completion feed line (Stage 1.3's complete pass) — emitted through
 * `TransitionEvents` with the `EVENT_KIND` catalog, never a free-string kind.
 */
export const FLOW_COMPLETED_EVENT = 'flow completed — all work settled';

/**
 * The heal-pass warning line (Stage 1.3's heal pass, INV-F4) for a terminal
 * flow that still holds blocking work — the crash-window backstop the
 * transition authority's in-transaction re-open cannot cover.
 */
export const FLOW_REOPENED_EVENT = 'flow re-opened: work is still in flight';

/**
 * The completion settle window (Stage 1.3's candidate filter): a flow whose
 * last write is fresher than this is not yet a completion candidate — the
 * guard mirrors `DoneHandler`'s protection against the sub-second gap between
 * a terminal write and a follow-on effect's journal enqueue. REUSED from the
 * reconciler's recency window (one value, one home) — callers import the
 * lifecycle constant, never the reconciler's.
 */
export const FLOW_SETTLE_SECONDS = RECENTLY_SETTLED_SECONDS;
