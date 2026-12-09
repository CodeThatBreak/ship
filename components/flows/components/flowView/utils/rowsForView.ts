import type { FlowSummary } from '@/types/flows';
import { FLOW_VIEW, type FlowView } from '../../../constants/flowViews';

/** Rows for the active view: a guard per view instead of a ternary chain. */
export function rowsForView(view: FlowView, active: FlowSummary[], finished: FlowSummary[]): FlowSummary[] {
  if (view === FLOW_VIEW.RUNNING) return active;
  if (view === FLOW_VIEW.FINISHED) return finished;
  return [...active, ...finished];
}
