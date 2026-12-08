import 'server-only';

import { NODE_STATUS, type EngineNodeStatus } from '../../constants/nodeStatus';

/**
 * The held node statuses the manual Mark-finished action cascade-cancels
 * (flow-lifecycle plan §1.4): `waiting` holds an armed wait (the common
 * stale case — an abandoned event listener with a null-deadline wait),
 * `awaiting_approval`/`approved` hold for the developer or the MR chain.
 * The cancel handler no-ops for `approved` (outside the `cancel` transition's
 * from-set); the journal stays uniform anyway.
 */
export const FINISH_HELD_NODE_STATUSES: readonly EngineNodeStatus[] = [
  NODE_STATUS.WAITING,
  NODE_STATUS.AWAITING_APPROVAL,
  NODE_STATUS.APPROVED,
];

/** String-set mirror of {@link FINISH_HELD_NODE_STATUSES} for membership checks over the engine's free-string row status. */
export const FINISH_HELD_NODE_STATUS_SET: ReadonlySet<string> = new Set(FINISH_HELD_NODE_STATUSES);

/**
 * The feed announcement for a manual close (flow-lifecycle plan §1.4).
 * Emitted through `TransitionEvents.lifecycle` — the free-text MESSAGE is
 * fine; only the event KIND must come from `EVENT_KIND`.
 */
export const FLOW_FINISHED_EVENT = 'flow marked finished by a developer';
