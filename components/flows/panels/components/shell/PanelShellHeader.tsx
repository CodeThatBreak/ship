'use client';

import type { Node } from '@/types/flow';
import { isFailedStatus, statusVariantOf } from '@/constants/flow';
import { Badge } from '@/components/ui/badge';
import { CostChip } from './CostChip';
import { panelTitle } from '../../utils/panelTitle';

/** The shell's sticky header: node title, status badge, cost chip, then any
 *  panel-specific header actions. */
export function PanelShellHeader({
  node,
  hideCost,
  headerEnd,
}: {
  node: Node;
  hideCost?: boolean;
  headerEnd?: React.ReactNode;
}) {
  return (
    <div className="flex items-center gap-2.5 px-5 py-3 border-b border-border shrink-0">
      <h2 className="m-0 text-[15px]">{panelTitle(node)}</h2>
      <Badge
        className={statusVariantOf(node.status)}
        variant={isFailedStatus(node.status) ? 'destructive' : undefined}
      >
        <span className="size-1.5 rounded-full bg-current" />
        {node.status.replace(/_/g, ' ')}
      </Badge>
      {!hideCost && <CostChip node={node} />}
      <div className="flex-1" />
      {headerEnd}
    </div>
  );
}
