import 'server-only';

import { NODE_STATUS, type EngineNodeStatus } from '../../../constants/nodeStatus';
import { isDeclaredPair } from '../../../runtime/transitions/utils/transitionLookup';
import type { PlanInput } from './schema';

/** Lifecycle copy when retry clears a failed plan with no turn to replay. */
export const PLAN_CHAT_READY_LIFECYCLE = 'plan chat is ready. Send a message to continue';

/** Narrow an untyped status string to the engine vocabulary, or null. */
const asEngineStatus = (status: string): EngineNodeStatus | null =>
  Object.values(NODE_STATUS).find(v => v === status) ?? null;

/**
 * A chat-revert candidate: a declared `running → candidate` pair on the
 * `chatRevert` row (T13) — a recorded pre-claim status outside that row's
 * to-set (e.g. `skipped`) must fall back, never reach `toStatusOf` and throw.
 */
const isChatRevertCandidate = (status: string): status is EngineNodeStatus => {
  const narrowed = asEngineStatus(status);
  return narrowed != null && isDeclaredPair('chatRevert', NODE_STATUS.RUNNING, narrowed);
};

/** A plan-retry-revert candidate: a declared `failed → candidate` pair. */
const isPlanRetryRevertCandidate = (status: string): status is EngineNodeStatus => {
  const narrowed = asEngineStatus(status);
  return narrowed != null && isDeclaredPair('planRetryRevert', NODE_STATUS.FAILED, narrowed);
};

/**
 * The `chatRevert` target for a recorded/live pre-claim status: the status
 * itself when it is a declared candidate, else `pending` (itself declared).
 */
export const chatRevertStatusOf = (status: string | null | undefined): EngineNodeStatus => {
  const trimmed = status?.trim() ?? '';
  return trimmed !== '' && isChatRevertCandidate(trimmed) ? trimmed : NODE_STATUS.PENDING;
};

/**
 * Status to restore after a reply-only or refused apply. When the engine has
 * already claimed the node (`running`), read the prior snapshot's
 * `previousStatus` instead of the live row.
 */
export const resolvePlanTurnPreviousStatus = (liveStatus: string, priorInput: PlanInput | null): EngineNodeStatus => {
  if (liveStatus !== NODE_STATUS.RUNNING) {
    return chatRevertStatusOf(liveStatus);
  }
  return chatRevertStatusOf(priorInput?.previousStatus);
};

/**
 * Target node status when retry finds no recorded plan turn (orphan / start
 * failure): honor `previousStatus` when safe, else `awaiting_approval` when a
 * plan artifact exists, otherwise `pending`.
 */
export const resolvePlanFailedRetryStatus = (recorded: PlanInput, hasPublishedPlan: boolean): EngineNodeStatus => {
  const prev = recorded.previousStatus?.trim();
  if (prev && isPlanRetryRevertCandidate(prev)) {
    return prev;
  }
  return hasPublishedPlan ? NODE_STATUS.AWAITING_APPROVAL : NODE_STATUS.PENDING;
};
