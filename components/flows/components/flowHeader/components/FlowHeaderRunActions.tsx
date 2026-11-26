import { Frame, Square } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { FLOW_STATUS } from '@/constants/flow';
import { FLOW_HEADER_TEXT } from '../constants/flowHeader';
import type { FlowHeaderRunActionsProps } from '../types/flowHeader';

export default function FlowHeaderRunActions({
  flow,
  onStopRun,
  stopPending,
}: FlowHeaderRunActionsProps) {
  const figmaUrl = flow.task.figmaUrls.at(0);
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

      {figmaUrl && (
        <Button
          variant="ghost"
          size="icon"
          aria-label={FLOW_HEADER_TEXT.OPEN_FIGMA}
          title={FLOW_HEADER_TEXT.OPEN_FIGMA}
          className="hidden size-8 text-muted-foreground hover:bg-muted/60 hover:text-foreground md:inline-flex"
          render={<a href={figmaUrl} target="_blank" rel="noopener noreferrer" />}
        >
          <Frame aria-hidden="true" className="size-3.5" />
        </Button>
      )}
    </>
  );
}
