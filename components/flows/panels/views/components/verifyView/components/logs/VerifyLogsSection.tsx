'use client';
import { useState } from 'react';
import { ChevronRight, ScrollText } from 'lucide-react';
import { cn } from 'cn';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { Card } from '@/components/ui/card';
import { LOGS_POLL_LABEL } from '../../constants/logs';
import type { SandboxSnapshot } from '../../hooks/useSandboxSnapshot';
import { lineCountOf } from '../../utils/formatVerify';
import { isLiveSandboxStatus } from '../../utils/sandboxStatus';
import { SandboxStatusChip } from '../SandboxStatusChip';
import { VerifyLogsBody } from './VerifyLogsBody';

/** The inline container-logs section: the deployed sandbox's `docker logs`
 *  tail in a collapsible card under the timeline (the header button + drawer
 *  this replaced). Starts expanded while the container is live (the parent
 *  keys it by status so a status change re-decides); the snapshot poll is
 *  the parent's (shared with the deployment card), so expanding costs no
 *  extra fetch. After teardown the section stays as the honest record: the
 *  container is gone, the report is durable. */
export function VerifyLogsSection(args: {
  sandbox: SandboxSnapshot | null;
  isPending: boolean;
  isError: boolean;
  error: unknown;
  onRetry: () => void;
  retryDisabled: boolean;
  dataUpdatedAt: number;
  live: boolean;
}) {
  const liveStatus = isLiveSandboxStatus(args.sandbox?.status ?? null);
  const [open, setOpen] = useState(liveStatus);
  const logs = args.sandbox?.logs ?? null;
  const lines = logs != null ? lineCountOf(logs) : 0;

  return (
    <Card className="p-3.5 mb-3.5">
      <Collapsible open={open} onOpenChange={setOpen}>
        <CollapsibleTrigger className="flex w-full items-center gap-2 text-left" aria-expanded={open}>
          <ScrollText size={13} className="text-muted-foreground shrink-0" />
          <span className="text-[11.5px] font-medium text-muted-foreground uppercase tracking-[0.8px]">
            Container logs
          </span>
          <SandboxStatusChip status={args.sandbox?.status ?? null} />
          {lines > 0 && <span className="text-[11px] text-muted-foreground">{lines} lines</span>}
          <span className="flex-1" />
          {args.live && liveStatus && <span className="text-[11px] text-info">{LOGS_POLL_LABEL}</span>}
          <ChevronRight
            size={14}
            className={cn(
              'text-muted-foreground shrink-0 transition-transform duration-150',
              open && 'rotate-90'
            )}
            aria-hidden
          />
        </CollapsibleTrigger>
        <CollapsibleContent>
          <div className="pt-3">
            <VerifyLogsBody
              sandbox={args.sandbox}
              isPending={args.isPending}
              isError={args.isError}
              error={args.error}
              onRetry={args.onRetry}
              retryDisabled={args.retryDisabled}
              dataUpdatedAt={args.dataUpdatedAt}
              liveStatus={liveStatus}
            />
          </div>
        </CollapsibleContent>
      </Collapsible>
    </Card>
  );
}
