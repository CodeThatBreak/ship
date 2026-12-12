'use client';
import { RefreshCw, ScrollText } from 'lucide-react';
import { CodeBlock, CodeBlockContent, CodeBlockCopyButton } from '@/components/ui/code-block';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { ErrorMessage } from '@/components/shared/ErrorMessage';
import { EmptyHint } from '@/components/shared/EmptyHint';
import { errorMessageOf } from '@/hooks/api/helpers/apiHelpers';
import { SANDBOX_STATUS, SANDBOX_STATUS_VARIANT, type SandboxStatusValue } from '../constants/sandbox';
import { useSandboxSnapshot } from '../hooks/useSandboxSnapshot';

const POLL_LABEL = 'live · refreshed every 3s';

const StatusChip = ({ status }: { status: string | null }) => {
  if (status == null) return null;
  const variant = SANDBOX_STATUS_VARIANT[status as SandboxStatusValue];
  return (
    <span className={`text-[11px] px-1.5 py-px rounded ${variant ?? 'bg-muted text-muted-foreground'}`}>
      {status}
    </span>
  );
};

/** Layout-mirroring skeleton (§2.8): status line + six log lines. */
const DrawerSkeleton = () => (
  <div className="flex flex-col gap-2 pt-1">
    <Skeleton className="h-4 w-40" />
    <Skeleton className="h-4 w-full" />
    <Skeleton className="h-4 w-full" />
    <Skeleton className="h-4 w-2/3" />
    <Skeleton className="h-4 w-5/6" />
    <Skeleton className="h-4 w-1/2" />
  </div>
);

const LogsBody = ({ logs, updatedAt }: { logs: string; updatedAt: number }) => (
  <div className="flex flex-col gap-2">
    {logs.trim().length === 0 ? (
      <EmptyHint icon={ScrollText}>The container has not printed anything yet.</EmptyHint>
    ) : (
      <>
        <CodeBlock size="sm" className="max-h-[calc(100vh-260px)] overflow-y-auto">
          <CodeBlockContent wrap>{logs}</CodeBlockContent>
          <CodeBlockCopyButton value={logs} className="absolute end-2 top-2" />
        </CodeBlock>
        <p className="text-[11px] text-muted-foreground m-0">
          {updatedAt > 0 ? `docker logs · updated ${new Date(updatedAt).toLocaleTimeString()}` : 'docker logs'}
        </p>
      </>
    )}
  </div>
);

/** The verify run's container-log drawer: `docker logs --tail` of the node's
 *  sandbox, fetched only while open. Live-polled every 3s while the node runs;
 *  after the run (or when the container is gone) it shows the honest empty
 *  state — logs die with the container, the report artifact is the record. */
export function VerifyLogsDrawer({
  flowId,
  nodeKey,
  open,
  onOpenChange,
  live,
}: {
  flowId: string;
  nodeKey: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  live: boolean;
}) {
  const { data, isPending, isError, error, refetch, isFetching, dataUpdatedAt } = useSandboxSnapshot(
    flowId,
    nodeKey,
    open,
    live
  );
  const sandbox = data?.sandbox ?? null;
  const liveStatus = sandbox != null && (sandbox.status === SANDBOX_STATUS.RUNNING || sandbox.status === SANDBOX_STATUS.PROVISIONING);

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="w-[560px]">
        <SheetHeader>
          <SheetTitle>Container logs</SheetTitle>
          <SheetDescription className="flex items-center gap-2">
            <StatusChip status={sandbox?.status ?? null} />
            {sandbox?.baseUrl && <span className="font-mono">{sandbox.baseUrl}</span>}
            {live && liveStatus && <span className="text-info">{POLL_LABEL}</span>}
            {!live && (
              <Button
                size="xs"
                variant="ghost"
                className="h-5 px-1.5 text-[11px]"
                disabled={isFetching}
                onClick={() => void refetch()}
              >
                <RefreshCw size={11} className={isFetching ? 'animate-spin' : ''} /> Refresh
              </Button>
            )}
          </SheetDescription>
        </SheetHeader>
        <div className="flex-1 overflow-y-auto px-5 py-4">
          {isPending ? (
            <DrawerSkeleton />
          ) : isError ? (
            <ErrorMessage
              title="The container logs could not be loaded"
              message={errorMessageOf(error) ?? 'Try again in a moment.'}
              action={{ label: 'Retry', onClick: () => void refetch(), disabled: isFetching }}
            />
          ) : sandbox == null || sandbox.status == null ? (
            <EmptyHint icon={ScrollText}>
              No sandbox row for this node yet — the container starts when the verify run provisions it.
            </EmptyHint>
          ) : !liveStatus ? (
            <EmptyHint icon={ScrollText}>
              The container was removed after the run (status: {sandbox.status}) — logs are no longer available. The
              verify report artifact is the durable record.
            </EmptyHint>
          ) : sandbox.logs == null ? (
            <EmptyHint icon={ScrollText}>The container could not be read — it may be shutting down.</EmptyHint>
          ) : (
            <LogsBody logs={sandbox.logs} updatedAt={dataUpdatedAt} />
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
