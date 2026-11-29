import type { FeedEvent } from "@/components/chat/timeline";
import { FLOW_EVENT_TYPE } from "@/constants/events";
import type { Node } from "@/types/flow";

const FAILURE_EVENT_TYPES = new Set<string>([
  FLOW_EVENT_TYPE.ERROR,
  FLOW_EVENT_TYPE.MR_FAILED,
  FLOW_EVENT_TYPE.INPUT_CONTRACT_VIOLATION,
  FLOW_EVENT_TYPE.OUTPUT_CONTRACT_VIOLATION,
  FLOW_EVENT_TYPE.OUTPUT_EXHAUSTED,
  FLOW_EVENT_TYPE.AGENT_REPORTED,
  FLOW_EVENT_TYPE.EFFECT_CONTRACT_VIOLATION,
]);

/** Latest failure-relevant event scoped to this node. */
export function latestNodeFailureEvent(
  events: readonly FeedEvent[],
  node: Node,
): FeedEvent | null {
  const scoped = events
    .map((event, index) => ({ event, index }))
    .filter(({ event }) =>
      event.nodeId === node.id || event.data?.nodeKey === node.nodeKey,
    )
    .sort((a, b) =>
      Date.parse(b.event.createdAt) - Date.parse(a.event.createdAt)
      || b.index - a.index,
    );

  for (const { event } of scoped) {
    if (
      event.message
      && event.message.trim()
      && (FAILURE_EVENT_TYPES.has(event.type) || event.type === FLOW_EVENT_TYPE.LIFECYCLE)
    ) {
      return event;
    }
  }
  return null;
}
