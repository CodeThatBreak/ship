import 'server-only';

import {
  ARTIFACT_STATUSES,
  BRANCH_STATUSES,
  COMMENT_STATUSES,
  PLAN_STEP_STATUSES,
  RUN_STATUSES,
  upperKeyedStatus,
} from '../../db/constants/rowStatuses';

/** Feed event `type` column and `db.emitEvent` first-class kinds. */
export const EVENT_KIND = {
  LIFECYCLE: 'lifecycle',
  ERROR: 'error',
  MR_FAILED: 'mr_failed',
  PIPELINE: 'pipeline',
  LOG: 'log',
  ASSISTANT: 'assistant',
  TOOL: 'tool',
  /** the agent's thinking stream (recovery re-attach + stream buffers emit
   *  it; the feed groups it with assistant/status — T36) */
  THINKING: 'thinking',
  STATUS: 'status',
  /** stage start refused: the materialized input missed the node's `consumes`
   *  / `input_map` targets (step 04, Invariant 5) */
  INPUT_CONTRACT_VIOLATION: 'input_contract_violation',
  /** a terminal outcome failed its declared output contract — never published
   *  (step 04, Invariant 5) */
  OUTPUT_CONTRACT_VIOLATION: 'output_contract_violation',
  /** the agent-output pipeline retries a contract miss with feedback
   *  (step 05, Invariant 6) */
  OUTPUT_RETRY: 'output_retry',
  /** the bounded feedback budget is spent — the node fails loudly (step 05) */
  OUTPUT_EXHAUSTED: 'output_exhausted',
  /** the agent answered with the standard error envelope — its reason is the
   *  failure, never retried (step 05) */
  AGENT_REPORTED: 'agent_reported',
  /** the agent answered with the standard reply envelope — its message goes
   *  to the node's chat, never retried (agent-converse-input-wait §3.2) */
  AGENT_REPLIED: 'agent_replied',
  /** step 08 (Invariant 10): the running agent failed its OWN node via the
   *  bounded `report_failure` tool — the reason is the agent's, carried
   *  through the authority's declared `agentReportedFailure` transition */
  AGENT_REPORTED_FAILURE: 'agent_reported_failure',
  /** a trigger lost the atomic claim (step 06, Invariant 11): the node is
   *  already in flight or not in the trigger's from-set. Debug-level and
   *  dedup-friendly in the UI — concurrent webhook/poller races on the same
   *  event emit one per losing source, so the feed groups identical skips. */
  SKIPPED_DUPLICATE_TRIGGER: 'skipped_duplicate_trigger',
  /** a not-yet-started node's config snapshot was edited in-flow (task 05):
   *  only `pending`/`failed` nodes accept the edit, the feed renders the
   *  changed keys, and the next run re-reads the edited snapshot */
  CONFIG_UPDATED: 'config_updated',
  /** a loop edge spent its whole iteration budget (T08, TR-07): the cycle
   *  did not converge, the loop is failed deterministically (the source node
   *  takes the declared `loopCapExceeded` transition) and never re-enters
   *  silently — `data` names `{from, to, iteration, cap}` */
  LOOP_CAP_EXCEEDED: 'loop_cap_exceeded',
  /** a declared effect verb refused to run: the fact it requires was never
   *  established (task 11, the effect-layer analogue of
   *  `input_contract_violation`) — `data` names `{verb, fact}` */
  EFFECT_CONTRACT_VIOLATION: 'effect_contract_violation',
} as const;

export type EventKind = (typeof EVENT_KIND)[keyof typeof EVENT_KIND];

/**
 * Agent port / `runs.status` terminal vocabulary — DERIVED from
 * `RUN_STATUSES` (`lib/db/constants/rowStatuses.ts`, the single source of
 * truth mirroring the PG `run_status` enum; T36). Do not re-declare values.
 */
export const RUN_STATUS = upperKeyedStatus(RUN_STATUSES);

export type RunStatus = (typeof RUN_STATUS)[keyof typeof RUN_STATUS];

/** Placeholder `runs.agent_ref` while the agent has not started yet (claim → persistRun). */
export const RUN_AGENT_REF = {
  PENDING: 'pending',
} as const;

/**
 * GitLab (or host) pipeline/job states — an EXTERNAL vocabulary (no PG
 * enum), declared once here (T36). The full set actually observed by the
 * gate loop / poller / comment ingestor / git-host adapter: the in-flight
 * states the gate keeps waiting on (`created` … `running`), the terminal
 * states it acts on (`success`/`failed`/`canceled`/`skipped`), and the
 * drive-forward states (`manual`/`blocked` — also the HostJob `manual`
 * play state in the git-host adapter).
 */
export const PIPELINE_STATUS = {
  CREATED: 'created',
  WAITING_FOR_RESOURCE: 'waiting_for_resource',
  PREPARING: 'preparing',
  PENDING: 'pending',
  RUNNING: 'running',
  SUCCESS: 'success',
  FAILED: 'failed',
  CANCELED: 'canceled',
  SKIPPED: 'skipped',
  MANUAL: 'manual',
  BLOCKED: 'blocked',
} as const;

export type PipelineStatus = (typeof PIPELINE_STATUS)[keyof typeof PIPELINE_STATUS];

/** Artifact row `kind` values the engine writes. */
export const ARTIFACT_KIND = {
  PLAN: 'plan',
  /** a diff fact's artifact — meta {branch, stat} (design §4.1, Task 06) */
  DIFF: 'diff',
  /** a run's token/cost usage — content is the RunUsagePayload JSON
   *  (use case 8d, Task 21) */
  USAGE: 'usage',
  /** one CI-gate fix agent's run result — the agent's final markdown
   *  summary of what it changed to green the pipeline */
  FIX: 'fix',
  /** a run's capped tool-call log — content is the TranscriptPayload JSON,
   *  the capability token masked out of every args preview (use case 8c,
   *  Task 22) */
  TRANSCRIPT: 'transcript',
  /** a retry-exhausted agent run's bad output — content is the raw response
   *  head, meta the code/budget/violations ledger (use case 8e, Task 20) */
  FAILED_OUTPUT: 'failed_output',
  /** a review run's posted-comment projection — the `postedHashes`
   *  idempotency ledger rides the meta (the built-in review node's home;
   *  task 19's `publish_review_comments` verb writes it declaratively) */
  REVIEW: 'review',
  /** a resolve run's summary/decisions ledger — the effect ledger rides the
   *  meta (the built-in resolve node's home) */
  RESOLVE: 'resolve',
  /** a held run's pending question (the reply envelope's message JSON) — meta
   *  carries the attempt id; `status === 'waiting'` + this artifact is how the
   *  UI/diagnostics distinguish "waiting for your input" from "waiting on a
   *  webhook/event source" (agent-converse-input-wait §3.3, D1) */
  INPUT_REQUEST: 'input_request',
  /** a loop edge's spent-iteration ledger (T08) — meta is the
   *  LoopIterations shape keyed by edge, anchored on the loop target node
   *  (the verify_progress precedent for bounded-loop budgets) */
  LOOP_ITERATIONS: 'loop_iterations',
} as const;

/** Derived from `ARTIFACT_STATUSES` (rowStatuses — PG `artifact_status`). */
export const ARTIFACT_STATUS = upperKeyedStatus(ARTIFACT_STATUSES);

/** MR comment row status — derived from `COMMENT_STATUSES` (rowStatuses —
 *  PG `comment_status`); includes `RESOLVING`/`WONTFIX`, which the previous
 *  hand-declared set omitted (T36). */
export const COMMENT_STATUS = upperKeyedStatus(COMMENT_STATUSES);

/** Plan-step row status — derived from `PLAN_STEP_STATUSES`. */
export const PLAN_STEP_STATUS = upperKeyedStatus(PLAN_STEP_STATUSES);

/** Branch row status — derived from `BRANCH_STATUSES` (PG `branch_status`). */
export const BRANCH_STATUS = upperKeyedStatus(BRANCH_STATUSES);

/** The `comments.resolved_by` value the engine's own comment effects stamp —
 *  the `commentStore.ingest` guard keys off it to never re-open agent-closed
 *  rows when the poller/webhook re-deliver the same note. */
export const RESOLVED_BY_AGENT = 'agent';

/** Settings keys stored in the app settings table. */
export const SETTING_KEY = {
  DEFAULT_MODEL: 'default_model',
} as const;
