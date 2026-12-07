'use client';

import type { Node } from '@/types/flow';
import { FLOW_STATUS, isFailedStatus, statusVariantOf } from '@/constants/flow';
import { Badge } from '@/components/ui/badge';
import { CostChip } from './CostChip';
import { panelTitle } from '../../utils/panelTitle';
import { waitingStatusCopy } from '../../../utils/nodeWaitState';

/** The shell's sticky header: node title, status badge, cost chip, then any
 *  panel-specific header actions. */
export const PanelShellHeader = ({
  node,
  hideCost,
  headerEnd,
}: {
  node: Node;
  hideCost?: boolean;
  headerEnd?: React.ReactNode;
}) => {
  // the waiting chip distinguishes the input hold from a wait_for source (§3.8)
  const statusText =
    node.status === FLOW_STATUS.WAITING ? waitingStatusCopy(node) : node.status.replace(/_/g, ' ');

  return (
    <div className="flex items-center gap-2.5 px-5 py-3 border-b border-border shrink-0">
      <h2 className="m-0 text-[15px]">{panelTitle(node)}</h2>
      <Badge
        className={statusVariantOf(node.status)}
        variant={isFailedStatus(node.status) ? 'destructive' : undefined}
      >
        <span className="size-1.5 rounded-full bg-current" />
        {statusText}
      </Badge>
      {!hideCost && <CostChip node={node} />}
      <div className="flex-1" />
      {headerEnd}
    </div>
  );
};