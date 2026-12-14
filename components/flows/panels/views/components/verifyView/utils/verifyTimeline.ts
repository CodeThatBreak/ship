/**
 * The verify run's full timeline model (the ActivitySteps design): one step
 * per engine phase with its activities. Step statuses are `runStepsOf`'s
 * (the tested derivation); this module assembles the steps on top of them.
 * Per-step rows live in `timelineActivities.ts`; formatting in
 * `formatVerify.ts`.
 */
import type { FeedEvent } from '@/components/chat/timeline';
import { FLOW_STATUS, isTerminalFlowStatus } from '@/constants/flow';
import type { Node } from '@/types/flow';
import { worktreeFactsOf } from '@/components/flows/panels/worktree/utils/worktreeFacts';
import { worktreeActivitiesOf, worktreeStatusOf } from '@/components/flows/panels/worktree/utils/worktreeStep';
import { RUN_STEP_STATUS, VERIFY_STEP, VERIFY_STEP_LABEL, type VerifyStepId } from '../constants/verify';
import type { RunStep, RunStepStatus } from '../types/verifyRun';
import type { TimelineStep } from '../types/verifyTimeline';
import { latestProgressOf } from './verifyArtifacts';
import { maxFixAttemptsOf, configFactsOf } from './verifyConfig';
import { runStepsOf } from './runSteps';
import { sandboxFactsOf } from './sandboxFacts';
import {
  bringUpActivitiesOf,
  fixActivitiesOf,
  healthActivitiesOf,
  teardownActivitiesOf,
} from './timelineActivities';
import { verifyingActivitiesOf } from './timelineAttemptActivities';

export type TimelineArgs = {
  node: Node;
  nodeEvents: FeedEvent[];
};

const statusesOf = (steps: RunStep[]): Map<VerifyStepId, RunStepStatus> =>
  new Map(steps.map(s => [s.id, s.status]));

const statusOf = (statuses: Map<VerifyStepId, RunStepStatus>, id: VerifyStepId): RunStepStatus =>
  statuses.get(id) ?? RUN_STEP_STATUS.PENDING;

const durationBetweenOf = (startedAt: string | null, endedAt: string | null): number | null => {
  if (startedAt == null) return null;
  if (endedAt == null) return null;
  return new Date(endedAt).getTime() - new Date(startedAt).getTime();
};

// ── the worktree step (the phase before the sandbox provisions) ──────────────

const worktreeStepOf = (node: Node, nodeEvents: FeedEvent[]): TimelineStep => {
  const facts = worktreeFactsOf(nodeEvents);
  const running = node.status === FLOW_STATUS.RUNNING;
  const terminal = node.status === FLOW_STATUS.FAILED || isTerminalFlowStatus(node.status);
  // the sandbox has begun provisioning ⇒ the worktree settled, whatever the
  // 500-row ring kept of its own events (the engine ensures it strictly first)
  const sandbox = sandboxFactsOf(nodeEvents);
  const settled = sandbox.provisionedAt != null || Object.keys(sandbox.phaseStarts).length > 0;
  const status = worktreeStatusOf(facts, running, terminal, settled);
  // the ensure's measured span: the binding (created/reused) through the
  // deps pass's outcome when one ran — "Worktree setup" done means deps too
  const endIso = facts.depsOutcomeAt ?? facts.readyAt;
  return {
    id: VERIFY_STEP.WORKTREE,
    title: VERIFY_STEP_LABEL[VERIFY_STEP.WORKTREE],
    status,
    durationMs: durationBetweenOf(facts.startedAt, endIso),
    liveDurationSince: status === RUN_STEP_STATUS.ACTIVE ? facts.startedAt : null,
    activities: worktreeActivitiesOf(nodeEvents, { terminal }),
  };
};

// ── the timeline ─────────────────────────────────────────────────────────────

/** The run's full timeline model. */
export const timelineStepsOf = ({ node, nodeEvents }: TimelineArgs): TimelineStep[] => {
  const statuses = statusesOf(runStepsOf({ node, nodeEvents }));
  const facts = sandboxFactsOf(nodeEvents);
  const progress = latestProgressOf(node);
  const budget = maxFixAttemptsOf(node);
  const cfg = configFactsOf(node);

  const provisioningStatus = statusOf(statuses, VERIFY_STEP.PROVISIONING);
  const provisioningStep: TimelineStep = {
    id: VERIFY_STEP.PROVISIONING,
    title: VERIFY_STEP_LABEL[VERIFY_STEP.PROVISIONING],
    status: provisioningStatus,
    // the provisioning → ready gap is the whole bring-up (container create +
    // install/start + the health wait — the engine does not emit the split)
    durationMs: durationBetweenOf(facts.provisionedAt, facts.readyAt),
    liveDurationSince: provisioningStatus === RUN_STEP_STATUS.ACTIVE ? facts.provisionedAt : null,
    activities: bringUpActivitiesOf(facts, cfg),
  };

  const verifyingStatus = statusOf(statuses, VERIFY_STEP.VERIFYING);
  const verifyingStep: TimelineStep = {
    id: VERIFY_STEP.VERIFYING,
    title: VERIFY_STEP_LABEL[VERIFY_STEP.VERIFYING],
    status: verifyingStatus,
    activities: verifyingActivitiesOf({ node, nodeEvents, active: verifyingStatus === RUN_STEP_STATUS.ACTIVE }),
  };

  const steps: TimelineStep[] = [
    worktreeStepOf(node, nodeEvents),
    provisioningStep,
    {
      id: VERIFY_STEP.HEALTH,
      title: VERIFY_STEP_LABEL[VERIFY_STEP.HEALTH],
      status: statusOf(statuses, VERIFY_STEP.HEALTH),
      // the health wait is inside the bring-up gap — a second clock would
      // imply a split the events do not carry
      activities: healthActivitiesOf(facts, cfg),
    },
    verifyingStep,
  ];

  if (budget > 0) {
    steps.push({
      id: VERIFY_STEP.FIX,
      title: VERIFY_STEP_LABEL[VERIFY_STEP.FIX],
      status: statusOf(statuses, VERIFY_STEP.FIX),
      activities: fixActivitiesOf(progress, nodeEvents),
    });
  }

  const teardownStatus = statusOf(statuses, VERIFY_STEP.TEARDOWN);
  steps.push({
    id: VERIFY_STEP.TEARDOWN,
    title: VERIFY_STEP_LABEL[VERIFY_STEP.TEARDOWN],
    status: teardownStatus,
    activities: teardownActivitiesOf(facts, teardownStatus),
  });
  return steps;
};
