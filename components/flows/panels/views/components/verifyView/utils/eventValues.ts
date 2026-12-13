/** Shared narrowing helpers for the verify panel's untyped wire values
 *  (event `data`, node `config`) — one implementation (the former copies in
 *  verifyRun/verifyTimeline differed only in trimming; whitespace-only
 *  strings are now uniformly null). */
import type { FeedEvent } from '@/components/chat/timeline';
import type { Node } from '@/types/flow';

export const stringOf = (value: unknown): string | null =>
  typeof value === 'string' && value.trim().length > 0 ? value : null;

export const numberOrNull = (value: unknown): number | null => (typeof value === 'number' ? value : null);

/** The node's events as a plain record — `{}` when the config snapshot is absent. */
export const configRecordOf = (node: Node): Record<string, unknown> =>
  (node.config ?? {}) as Record<string, unknown>;

/** The node's own events, oldest first (the feed is merged and sorted). */
export const nodeEventsOf = (events: FeedEvent[], nodeId: string): FeedEvent[] =>
  events.filter(e => e.nodeId === nodeId);

/** The event's display message — '' (never null) for regex/matching callers. */
export const messageOf = (event: FeedEvent): string => event.message ?? '';
