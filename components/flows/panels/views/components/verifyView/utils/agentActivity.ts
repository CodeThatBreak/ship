/** Agent-run observability: tool calls + run lifecycle markers, the fix
 *  loop's markers, and start/finish duration pairing by correlationId. */
import type { FeedEvent } from '@/components/chat/timeline';
import { EVENT_CODE } from '@/constants/eventCodes';
import { FLOW_EVENT_TYPE } from '@/constants/events';
import { AGENT_RUN_LIFECYCLE_PATTERN, FIX_MARKER_PATTERN } from '../constants/legacyEventPatterns';
import { messageOf, numberOrNull } from './eventValues';

const AGENT_ACTIVITY_CODES: ReadonlySet<string> = new Set([
  EVENT_CODE.AGENT_RUN_STARTED,
  EVENT_CODE.AGENT_RUN_FINISHED,
  EVENT_CODE.AGENT_RUN_ERRORED,
]);

/** The agent runs' observable activity for this node: tool calls and the
 *  verification/fix agents' run lifecycle markers. Coded rows classify by
 *  code alone — the fix run shares the verification run's codes, and an
 *  errored run is type `error`, so the `type` check only guards pre-code
 *  rows. Command mode has none. */
export const agentActivityOf = (nodeEvents: FeedEvent[]): FeedEvent[] =>
  nodeEvents.filter(event => {
    if (event.type === FLOW_EVENT_TYPE.TOOL) return true;
    if (event.code != null) return AGENT_ACTIVITY_CODES.has(event.code);
    if (event.type !== FLOW_EVENT_TYPE.LIFECYCLE) return false;
    return AGENT_RUN_LIFECYCLE_PATTERN.test(messageOf(event));
  });

const FIX_MARKER_CODES: ReadonlySet<string> = new Set([
  EVENT_CODE.VERIFY_FIX_STARTED,
  EVENT_CODE.SANDBOX_RESTARTED_FOR_FIX,
  EVENT_CODE.SANDBOX_HEALTHY_AFTER_FIX,
]);

/** The fix loop's lifecycle markers ("verification failed. Fix run 1/3",
 *  "sandbox restarted for fix run 1", "sandbox healthy again after fix run 1").
 *  Serves the timeline's fix-cycle rows — the step tracker reads the durable
 *  phase instead (runStepsOf). Coded rows match by code; pre-code rows
 *  (`code == null`) fall back to the message regex. */
export const fixRunMarkersOf = (nodeEvents: FeedEvent[]): FeedEvent[] =>
  nodeEvents.filter(event => {
    if (event.code != null) return FIX_MARKER_CODES.has(event.code);
    if (event.type !== FLOW_EVENT_TYPE.LIFECYCLE) return false;
    return FIX_MARKER_PATTERN.test(messageOf(event));
  });

// ── run durations (docs/plans/event-codes-plan.md, "Duration derivation") ────

const AGENT_RUN_FINISH_STATUS: Readonly<Record<string, 'finished' | 'errored'>> = {
  [EVENT_CODE.AGENT_RUN_FINISHED]: 'finished',
  [EVENT_CODE.AGENT_RUN_ERRORED]: 'errored',
};

export type PairedDuration = {
  code: string;
  startedAt: string;
  durationMs: number;
  status: 'finished' | 'errored';
};

/** Pairs agent-run start/finish events by `correlationId`
 *  (docs/plans/event-codes-plan.md, "Duration derivation"). Only rows with a
 *  non-null correlationId participate; each `agent_run.started` pairs with
 *  the oldest finish sibling sharing its correlationId (events arrive
 *  oldest-first) — a start without a finish sibling is excluded. The
 *  finish's `data.durationMs` is the duration authority; `createdAt`
 *  subtraction is the fallback. */
export const pairDurations = (events: FeedEvent[]): PairedDuration[] => {
  const started = new Map<string, FeedEvent>();
  const rows: PairedDuration[] = [];
  for (const e of events) {
    if (e.correlationId == null) continue;
    if (e.code === EVENT_CODE.AGENT_RUN_STARTED) {
      if (!started.has(e.correlationId)) started.set(e.correlationId, e);
      continue;
    }
    if (e.code == null) continue;
    const status = AGENT_RUN_FINISH_STATUS[e.code];
    if (status == null) continue;
    const start = started.get(e.correlationId);
    if (start == null) continue;
    started.delete(e.correlationId);
    const stamped = numberOrNull(e.data?.durationMs);
    const fallbackMs = Date.parse(e.createdAt) - Date.parse(start.createdAt);
    rows.push({ code: e.code, startedAt: start.createdAt, durationMs: stamped ?? fallbackMs, status });
  }
  return rows;
};
