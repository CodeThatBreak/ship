'use client';
import { ScrollText } from 'lucide-react';
import { CodeBlock, CodeBlockContent, CodeBlockCopyButton } from '@/components/ui/code-block';
import { Skeleton } from '@/components/ui/skeleton';
import { EmptyHint } from '@/components/shared/EmptyHint';
import { ErrorMessage } from '@/components/shared/ErrorMessage';
import { errorMessageOf } from '@/hooks/api/helpers/apiHelpers';
import {
  LOGS_EMPTY_NO_OUTPUT,
  LOGS_EMPTY_NO_ROW,
  LOGS_EMPTY_UNREADABLE,
  LOGS_ERROR_FALLBACK,
  LOGS_ERROR_TITLE,
} from '../../constants/logs';
import type { SandboxSnapshot } from '../../hooks/useSandboxSnapshot';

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

const logsWithContentOf = (args: { logs: string; dataUpdatedAt: number }) => (
  <div className="flex flex-col gap-2">
    <CodeBlock size="sm" className="max-h-[320px] overflow-y-auto">
      <CodeBlockContent wrap>{args.logs}</CodeBlockContent>
      <CodeBlockCopyButton value={args.logs} className="absolute end-2 top-2" />
    </CodeBlock>
    <p className="text-[11px] text-muted-foreground m-0">
      docker logs · updated {args.dataUpdatedAt > 0 ? new Date(args.dataUpdatedAt).toLocaleTimeString() : '—'}
    </p>
  </div>
);

/** The logs section's body by state (pending → error → no row → removed →
 *  unreadable → empty → content) — a guard-clause chain, not a nested
 *  JSX ternary. */
export function VerifyLogsBody(args: {
  sandbox: SandboxSnapshot | null;
  isPending: boolean;
  isError: boolean;
  error: unknown;
  onRetry: () => void;
  retryDisabled: boolean;
  dataUpdatedAt: number;
  liveStatus: boolean;
}) {
  if (args.isPending) return <LogsSkeleton />;
  if (args.isError) {
    return (
      <ErrorMessage
        title={LOGS_ERROR_TITLE}
        message={errorMessageOf(args.error) ?? LOGS_ERROR_FALLBACK}
        action={{ label: 'Retry', onClick: args.onRetry, disabled: args.retryDisabled }}
      />
    );
  }
  if (args.sandbox == null || args.sandbox.status == null) {
    return <EmptyHint icon={ScrollText}>{LOGS_EMPTY_NO_ROW}</EmptyHint>;
  }
  if (!args.liveStatus) {
    return (
      <EmptyHint icon={ScrollText}>
        The container was removed after the run (status: {args.sandbox.status}) — logs are no longer available. The
        verify report artifact is the durable record.
        {args.sandbox.error != null && <> Sandbox error: {args.sandbox.error}</>}
      </EmptyHint>
    );
  }
  if (args.sandbox.logs == null) return <EmptyHint icon={ScrollText}>{LOGS_EMPTY_UNREADABLE}</EmptyHint>;
  if (args.sandbox.logs.trim().length === 0) return <EmptyHint icon={ScrollText}>{LOGS_EMPTY_NO_OUTPUT}</EmptyHint>;
  return logsWithContentOf({ logs: args.sandbox.logs, dataUpdatedAt: args.dataUpdatedAt });
}
