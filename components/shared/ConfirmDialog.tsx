'use client';
/**
 * Generic confirm dialog (the styled AlertDialog that replaced the native
 * confirm()): a title, an explanation, an optional in-dialog error, an
 * explicit Cancel and a busy-aware confirm action. Owns no data — everything
 * arrives through props. While `busy`, both actions are disabled and the
 * dialog cannot be dismissed: a request in flight cannot be cancelled from
 * here, because it would still land server-side.
 */
import type { ReactNode } from 'react';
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

export function ConfirmDialog({
  open,
  onClose,
  title,
  description,
  busy = false,
  errorMessage,
  onConfirm,
  confirmLabel,
  confirmIcon,
  destructive = false,
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  description: ReactNode;
  /** true while the confirm request is in flight (both actions disabled) */
  busy?: boolean;
  /** failure detail from the last confirm attempt, shown inside the dialog */
  errorMessage?: string | null;
  onConfirm: () => void;
  confirmLabel: string;
  confirmIcon?: ReactNode;
  /** destructive styling for the confirm action (delete-style confirms) */
  destructive?: boolean;
}) {
  return (
    <AlertDialog
      open={open}
      onOpenChange={v => {
        if (!v && !busy) onClose();
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        {errorMessage ? (
          <p role="alert" className="text-sm text-destructive m-0">
            {errorMessage}
          </p>
        ) : null}
        <AlertDialogFooter>
          <AlertDialogCancel onClick={onClose} disabled={busy}>
            Cancel
          </AlertDialogCancel>
          <AlertDialogAction variant={destructive ? 'destructive' : undefined} onClick={onConfirm} disabled={busy}>
            {busy ? <Spinner /> : confirmIcon} {confirmLabel}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
