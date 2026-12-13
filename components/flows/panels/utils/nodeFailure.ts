import type { FeedEvent } from '@/components/chat/timeline';
import { FLOW_EVENT_TYPE } from '@/constants/events';
import type { Node } from '@/types/flow';

const FAILURE_EVENT_TYPES = new Set<string>([
  FLOW_EVENT_TYPE.ERROR,
  FLOW_EVENT_TYPE.MR_FAILED,
  FLOW_EVENT_TYPE.INPUT_CONTRACT_VIOLATION,
  FLOW_EVENT_TYPE.OUTPUT_CONTRACT_VIOLATION,
  FLOW_EVENT_TYPE.OUTPUT_EXHAUSTED,
  FLOW_EVENT_TYPE.AGENT_REPORTED,
  FLOW_EVENT_TYPE.EFFECT_CONTRACT_VIOLATION,
]);

/** Latest failure-relevant event scoped to this node. A real `error` event
 *  always wins over a newer lifecycle row (a "sandbox destroyed (…)" marker
 *  must never shadow the worktree/attempt failure that caused it); within a
 *  class the newest wins. */
export function latestNodeFailureEvent(events: readonly FeedEvent[], node: Node): FeedEvent | null {
  const scoped = events
    .map((event, index) => ({ event, index }))
    .filter(({ event }) => event.nodeId === node.id || event.data?.nodeKey === node.nodeKey)
    .filter(({ event }) => event.message && event.message.trim())
    .sort((a, b) => Date.parse(b.event.createdAt) - Date.parse(a.event.createdAt) || b.index - a.index);
  const newestOf = (predicate: (type: string) => boolean): FeedEvent | null =>
    scoped.find(({ event }) => predicate(event.type))?.event ?? null;
  return (
    newestOf(type => type === FLOW_EVENT_TYPE.ERROR) ??
    newestOf(type => FAILURE_EVENT_TYPES.has(type)) ??
    newestOf(type => type === FLOW_EVENT_TYPE.LIFECYCLE)
  );
}
