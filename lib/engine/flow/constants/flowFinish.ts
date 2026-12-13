import 'server-only';

import { NODE_STATUS, type EngineNodeStatus } from '../../constants/nodeStatus';

/**
 * The held node statuses the manual Mark-finished action cascade-cancels
 * (flow-lifecycle plan §1.4): `waiting` holds an armed wait (the common
 * stale case — an abandoned event listener with a null-deadline wait),
 * `awaiting_approval`/`approved` hold for the developer or the MR chain.
 * `waiting`/`awaiting_approval` settle through the cancel journal; an
 * `approved` node instead takes the declared `finishApproved` forced
 * terminal (`approved -> done`, T09) — it is outside the `cancel` from-set,
 * and leaving it `approved` would strand a blocking node on the terminal
 * flow for the reconciler's heal pass to re-open.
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
