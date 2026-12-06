import { Square } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { FLOW_STATUS } from '@/constants/flow';
import { FLOW_HEADER_TEXT } from '../constants/flowHeader';
import type { FlowHeaderRunActionsProps } from '../types/flowHeader';

export default function FlowHeaderRunActions({
  flow,
  onStopRun,
  stopPending,
}: FlowHeaderRunActionsProps) {
  const canStopRun = flow.nodes.some(node => node.status === FLOW_STATUS.RUNNING);

  return (
    <>
      {canStopRun && (
        <Button
          variant="outline"
          size="icon"
          aria-label={FLOW_HEADER_TEXT.STOP_ACTIVE_RUN}
          title={FLOW_HEADER_TEXT.STOP_ACTIVE_RUN}
          disabled={stopPending}
          onClick={onStopRun}
          className="size-8 rounded-lg bg-card text-foreground hover:bg-muted"
        >
          <Square aria-hidden="true" className="size-2.5 fill-current" />
        </Button>
      )}
    </>
  );
}
