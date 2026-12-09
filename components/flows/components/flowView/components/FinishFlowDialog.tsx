'use client';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Spinner } from '@/components/ui/spinner';
import { Flag } from 'lucide-react';
import type { FlowSummary } from '@/types/flows';

/**
 * Mark-finished confirm: styled AlertDialog (not the native confirm). The
 * finish action belongs to the caller — this dialog is display-only. Unlike
 * Delete this is terminal-but-not-destructive, so the action keeps the default
 * (non-destructive) variant.
 */
export function FinishFlowDialog({
  flow,
  busy,
  errorMessage,
  onConfirm,
  onClose,
}: {
  flow: FlowSummary | null;
  /** the finish mutation is in flight for this very flow */
  busy: boolean;
  errorMessage?: string | null;
  onConfirm: (flow: FlowSummary) => void;
  onClose: () => void;
}) {
  return (
    <AlertDialog
      open={flow != null}
      onOpenChange={v => {
        if (!v) onClose();
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Finish flow for &quot;{flow?.taskKey}&quot;?</AlertDialogTitle>
          <AlertDialogDescription>
            The flow is closed for good: it is marked finished and its local worktree (if any) is removed, like any
            finished flow&apos;s. A flow with a running node cannot be finished — stop the run first.
          </AlertDialogDescription>
        </AlertDialogHeader>
        {errorMessage ? (
          <p role="alert" className="text-sm text-destructive m-0">
            {errorMessage}
          </p>
        ) : null}
        <AlertDialogFooter>
          <AlertDialogCancel onClick={onClose}>Cancel</AlertDialogCancel>
          <AlertDialogAction onClick={() => flow && onConfirm(flow)} disabled={busy}>
            {busy ? <Spinner /> : <Flag size={13} />} Mark finished
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}