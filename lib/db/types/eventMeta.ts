import 'server-only';

/**
 * Optional code/correlation metadata stamped onto an emitted event
 * (docs/plans/event-codes-plan.md). Lives outside `eventStore.ts` — a class
 * file exports only its class (classFilePurity gate, AGENTS §3.2).
 */
export interface EventMeta {
  code?: string;
  correlationId?: string;
  attemptId?: string;
  activityGroup?: string;
}
