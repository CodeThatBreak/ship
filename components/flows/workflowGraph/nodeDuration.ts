import type { Node } from '@/types/flow';
import { fmtDuration } from '@/lib/format';

/**
 * stepDurationLabel — the DAG node card's step-duration label, derived from
 * the backend's timing stamps (`nodes.started_at`/`finished_at`, stamped by
 * the TransitionAuthority). Shown only for a COMPLETED leg: both stamps
 * present, parseable, and ordered — a running node has no finishedAt yet, so
 * its label stays empty rather than a stale guess. Empty string when unknown
 * (legacy rows predate the stamps), never "0s".
 */
export function stepDurationLabel(node: Pick<Node, 'startedAt' | 'finishedAt'>): string {
  if (!node.startedAt || !node.finishedAt) return '';
  const start = new Date(node.startedAt).getTime();
  const end = new Date(node.finishedAt).getTime();
  if (Number.isNaN(start) || Number.isNaN(end) || end < start) return '';
  return fmtDuration(end - start);
}
