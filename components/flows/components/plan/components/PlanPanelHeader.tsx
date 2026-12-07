'use client';
import type { Node } from '@/types/flow';
import { FLOW_STATUS, isFailedStatus, statusVariantOf } from '@/constants/flow';
import { Badge } from '@/components/ui/badge';
import { waitingStatusCopy } from '../../../utils/nodeWaitState';

/**
 * Sticky plan panel header: title and status badge. Usage lives in its own
 * tab, keeping the header focused on plan state. Before the first plan, the
 * composer is the plan input and starts focused (docs/plan-conversation-refine.md §4b).
 */
export const PlanPanelHeader = ({ node }: { node: Node }) => {
  // the waiting chip distinguishes the input hold from a wait_for source (§3.8)
  const statusText =
    node.status === FLOW_STATUS.WAITING ? waitingStatusCopy(node) : node.status.replace(/_/g, ' ');

  return (
    <div className="flex items-center gap-2.5 px-5 py-3 border-b border-border shrink-0">
      <h2 className="m-0 text-[15px]">Implementation plan</h2>
      <Badge className={statusVariantOf(node.status)} variant={isFailedStatus(node.status) ? 'destructive' : undefined}>
        <span className="size-1.5 rounded-full bg-current" />
        {statusText}
      </Badge>
    </div>
  );
};