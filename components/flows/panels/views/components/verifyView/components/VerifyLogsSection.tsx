'use client';
import { useState } from 'react';
import { ChevronRight, ScrollText } from 'lucide-react';
import { CodeBlock, CodeBlockContent, CodeBlockCopyButton } from '@/components/ui/code-block';
import { Skeleton } from '@/components/ui/skeleton';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { Card } from '@/components/ui/card';
import { ErrorMessage } from '@/components/shared/ErrorMessage';
import { EmptyHint } from '@/components/shared/EmptyHint';
import { errorMessageOf } from '@/hooks/api/helpers/apiHelpers';
import { SANDBOX_STATUS } from '../constants/sandbox';
import type { SandboxSnapshot } from '../hooks/useSandboxSnapshot';
import { SandboxStatusChip } from './SandboxStatusChip';

const POLL_LABEL = 'live · refreshed every 3s';

/** Layout-mirroring skeleton (§2.8): status line + five log lines. */
const LogsSkeleton = () => (
  <div className="flex flex-col gap-2 pt-1">
    <Skeleton className="h-4 w-40" />
    <Skeleton className="h-4 w-full" />
    <Skeleton className="h-4 w-full" />
    <Skeleton className="h-4 w-2/3" />
    <Skeleton className="h-4 w-5/6" />
    <Skeleton className="h-4 w-1/2" />
  </div>
);

const lineCountOf = (logs: string): number =>
  logs.trim().length === 0 ? 0 : logs.trimEnd().split('\n').length;

/** The inline container-logs section: the deployed sandbox's `docker logs`
 *  tail in a collapsible card under the timeline (the header button + drawer
 *  this replaced). Starts expanded while the container is live (the timeline's
 *  default-open rule — the parent keys it by status so a status change
 *  re-decides); the snapshot poll is the parent's (shared with the deployment
 *  card), so expanding costs no extra fetch. After teardown the section
 *  stays as the honest record: the container is gone, the report is durable. */
export function VerifyLogsSection({
  sandbox,
  isPending,
  isError,
  error,
  onRetry,
  retryDisabled,
  dataUpdatedAt,
  live,
}: {
  sandbox: SandboxSnapshot | null;
  isPending: boolean;
  isError: boolean;
  error: unknown;
  onRetry: () => void;
  retryDisabled: boolean;
  dataUpdatedAt: number;
  live: boolean;
}) {
  const liveStatus =
    sandbox?.status === SANDBOX_STATUS.RUNNING || sandbox?.status === SANDBOX_STATUS.PROVISIONING;
  const [open, setOpen] = useState(liveStatus);
  const logs = sandbox?.logs ?? null;
  const lines = logs != null ? lineCountOf(logs) : 0;

  return (
    <Card className="p-3.5 mb-3.5">
      <Collapsible open={open} onOpenChange={setOpen}>
        <CollapsibleTrigger className="flex w-full items-center gap-2 text-left" aria-expanded={open}>
          <ScrollText size={13} className="text-muted-foreground shrink-0" />
          <span className="text-[11.5px] font-medium text-muted-foreground uppercase tracking-[0.8px]">
            Container logs
          </span>
          <SandboxStatusChip status={sandbox?.status ?? null} />
          {lines > 0 && <span className="text-[11px] text-muted-foreground">{lines} lines</span>}
          <span className="flex-1" />
          {live && liveStatus && <span className="text-[11px] text-info">{POLL_LABEL}</span>}
          <ChevronRight
            size={14}
            className="text-muted-foreground shrink-0 transition-transform duration-150"
            style={{ transform: open ? 'rotate(90deg)' : 'none' }}
            aria-hidden
          />
        </CollapsibleTrigger>
        <CollapsibleContent>
          <div className="pt-3">
            {isPending ? (
              <LogsSkeleton />
            ) : isError ? (
              <ErrorMessage
                title="The container logs could not be loaded"
                message={errorMessageOf(error) ?? 'Try again in a moment.'}
                action={{ label: 'Retry', onClick: onRetry, disabled: retryDisabled }}
              />
            ) : sandbox == null || sandbox.status == null ? (
              <EmptyHint icon={ScrollText}>
                No sandbox row for this node yet — the container starts when the verify run provisions it.
              </EmptyHint>
            ) : !liveStatus ? (
              <EmptyHint icon={ScrollText}>
                The container was removed after the run (status: {sandbox.status}) — logs are no longer available.
                The verify report artifact is the durable record.
              </EmptyHint>
            ) : logs == null ? (
              <EmptyHint icon={ScrollText}>The container could not be read — it may be shutting down.</EmptyHint>
            ) : logs.trim().length === 0 ? (
              <EmptyHint icon={ScrollText}>The container has not printed anything yet.</EmptyHint>
            ) : (
              <div className="flex flex-col gap-2">
                <CodeBlock size="sm" className="max-h-[320px] overflow-y-auto">
                  <CodeBlockContent wrap>{logs}</CodeBlockContent>
                  <CodeBlockCopyButton value={logs} className="absolute end-2 top-2" />
                </CodeBlock>
                <p className="text-[11px] text-muted-foreground m-0">
                  docker logs · updated {dataUpdatedAt > 0 ? new Date(dataUpdatedAt).toLocaleTimeString() : '—'}
                </p>
              </div>
            )}
          </div>
        </CollapsibleContent>
      </Collapsible>
    </Card>
  );
}
