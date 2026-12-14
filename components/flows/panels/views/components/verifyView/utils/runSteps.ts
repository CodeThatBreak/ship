/** The run's step tracker: worktree → provisioning → health → verifying →
 *  (fix) → teardown. The durable phase is the run's state — the engine
 *  persists the fix loop's fixing/health sub-phases into `verify_progress`,
 *  so the tracker reads it directly; statuses derive from the phase, the
 *  sandbox events and the run's concluded status (terminal, or the
 *  awaiting_approval hold that carries the verdict). Each step's status is its
 *  own guard-clause helper (no nested ternaries). */
import type { FeedEvent } from '@/components/chat/timeline';
import { FLOW_STATUS } from '@/constants/flow';
import type { Node } from '@/types/flow';
import { RUN_STEP_STATUS, VERIFY_PHASE, VERIFY_STEP, type RunStepStatus } from '../constants/verify';
import type { RunStep } from '../types/verifyRun';
import { inFlightAttemptOf } from './verifyAttempts';
import { isVerdictVisibleStatus, latestProgressOf, verdictOf } from './verifyArtifacts';
import { maxFixAttemptsOf } from './verifyConfig';
import { hasSandboxReady, sandboxFactsOf } from './sandboxFacts';

type RunStepsContext = {
  running: boolean;
  terminal: boolean;
  passed: boolean;
  /** a `sandbox.ready` (or a durable phase past provisioning) exists */
  provisioned: boolean;
  /** positive evidence provisioning itself has begun */
  provisioningBegun: boolean;
  /** the worktree ensure settled (sandbox begun or provisioned) */
  worktreeSettled: boolean;
  fixInFlight: boolean;
  healthRecheck: boolean;
  fixUsed: number;
  budget: number;
};

const provisioningStatusOf = (ctx: RunStepsContext): RunStepStatus => {
  if (ctx.terminal) {
    if (ctx.provisioned) return RUN_STEP_STATUS.DONE;
    if (ctx.worktreeSettled) return RUN_STEP_STATUS.FAILED;
    return RUN_STEP_STATUS.SKIPPED;
  }
  if (ctx.provisioned) return RUN_STEP_STATUS.DONE;
  if (ctx.provisioningBegun) return RUN_STEP_STATUS.ACTIVE;
  return RUN_STEP_STATUS.PENDING;
};

const healthStatusOf = (ctx: RunStepsContext): RunStepStatus => {
  if (ctx.terminal) {
    if (ctx.provisioned) return RUN_STEP_STATUS.DONE;
    return RUN_STEP_STATUS.SKIPPED;
  }
  if (ctx.healthRecheck) return RUN_STEP_STATUS.ACTIVE;
  if (ctx.provisioned) return RUN_STEP_STATUS.DONE;
  return RUN_STEP_STATUS.PENDING;
};

const verifyingStatusOf = (ctx: RunStepsContext): RunStepStatus => {
  if (ctx.terminal) {
    if (ctx.passed) return RUN_STEP_STATUS.DONE;
    return RUN_STEP_STATUS.FAILED;
  }
  if (ctx.fixInFlight || ctx.healthRecheck) return RUN_STEP_STATUS.PENDING;
  if (ctx.provisioned) return RUN_STEP_STATUS.ACTIVE;
  return RUN_STEP_STATUS.PENDING;
};

const fixStatusOf = (ctx: RunStepsContext): RunStepStatus => {
  if (ctx.terminal) {
    if (ctx.fixUsed > 0) return RUN_STEP_STATUS.DONE;
    return RUN_STEP_STATUS.SKIPPED;
  }
  if (ctx.fixInFlight) return RUN_STEP_STATUS.ACTIVE;
  if (ctx.fixUsed > 0) return RUN_STEP_STATUS.DONE;
  return RUN_STEP_STATUS.PENDING;
};

const teardownStatusOf = (ctx: RunStepsContext): RunStepStatus => {
  if (ctx.terminal) return RUN_STEP_STATUS.DONE;
  if (ctx.running) return RUN_STEP_STATUS.PENDING;
  return RUN_STEP_STATUS.SKIPPED;
};

const contextOf = (node: Node, nodeEvents: FeedEvent[]): RunStepsContext => {
  const progress = latestProgressOf(node);
  const phase = progress?.phase ?? null;
  const sandbox = sandboxFactsOf(nodeEvents);
  // any persisted phase past provisioning means the sandbox came up — the
  // durable truth when the ready event has fallen out of the feed's ring
  const provisioned = hasSandboxReady(nodeEvents) || (phase != null && phase !== VERIFY_PHASE.PROVISIONING);
  // positive evidence the provisioning itself has begun (the provisioning
  // marker or any sub-phase begin) — the gate that keeps the worktree step
  // the only spinner while the worktree ensure runs
  const provisioningBegun = sandbox.provisionedAt != null || Object.keys(sandbox.phaseStarts).length > 0;
  const running = node.status === FLOW_STATUS.RUNNING;
  return {
    running,
    // "concluded" in the step tracker's sense: the run is over and its verdict
    // is recorded — terminal statuses and the awaiting_approval hold (the
    // run's verdict rides the hold; without this the tracker spins 'verifying'
    // beside the verdict card). The node STATUS need not be terminal there —
    // approval still moves it — but the RUN is.
    terminal: isVerdictVisibleStatus(node.status),
    passed: verdictOf(node)?.passed === true,
    provisioned,
    provisioningBegun,
    // the worktree step settles once the sandbox has begun provisioning — the
    // ensure is strictly first, so ring-drop of its ready marker is not a failure
    worktreeSettled: provisioningBegun || provisioned,
    // the fix cycle owns the run between 'fixing' (the fix run executes) and
    // 'health' (the container restarts + re-runs its health wait); the
    // re-verify afterwards reads 'verifying' again — the durable phase
    fixInFlight: running && phase === VERIFY_PHASE.FIXING,
    healthRecheck: running && phase === VERIFY_PHASE.HEALTH,
    fixUsed: progress?.fixes ?? 0,
    budget: maxFixAttemptsOf(node),
  };
};

/** The run's step tracker. The provisioning step turns 'active' only on
 *  POSITIVE sandbox evidence — before that the engine is running the
 *  worktree ensure, so the worktree step is the active one. The engine's
 *  strict sequence worktree → sandbox → verify keeps exactly one spinner. */
export const runStepsOf = (args: { node: Node; nodeEvents: FeedEvent[] }): RunStep[] => {
  const { node, nodeEvents } = args;
  const ctx = contextOf(node, nodeEvents);
  const verifyingActive = ctx.provisioned && !ctx.terminal && !ctx.fixInFlight && !ctx.healthRecheck;

  const steps: RunStep[] = [
    { id: VERIFY_STEP.PROVISIONING, status: provisioningStatusOf(ctx) },
    { id: VERIFY_STEP.HEALTH, status: healthStatusOf(ctx) },
    {
      id: VERIFY_STEP.VERIFYING,
      status: verifyingStatusOf(ctx),
      detail: verifyingActive ? `attempt ${inFlightAttemptOf(nodeEvents)}` : undefined,
    },
  ];

  // watch mode (budget 0) has no fix loop — the step doesn't exist for it
  if (ctx.budget > 0) {
    steps.push({
      id: VERIFY_STEP.FIX,
      status: fixStatusOf(ctx),
      detail: ctx.fixInFlight ? `fix run ${ctx.fixUsed} of ${ctx.budget}` : undefined,
    });
  }

  steps.push({
    id: VERIFY_STEP.TEARDOWN,
    status: teardownStatusOf(ctx),
    detail: ctx.terminal ? 'container removed' : undefined,
  });
  return steps;
};
