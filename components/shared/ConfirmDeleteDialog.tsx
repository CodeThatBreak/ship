'use client';
/**
 * Generic destructive-confirm dialog: the `ConfirmDialog` infra dialog preset
 * to the destructive variant with a trash icon. Drop-in for any list row's
 * Delete action — owns no data, everything arrives through props.
 */
import type { ReactNode } from 'react';
import { Trash2 } from 'lucide-react';
import { ConfirmDialog } from '@/components/shared/ConfirmDialog';

export function ConfirmDeleteDialog({
  confirmLabel,
  ...props
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description: ReactNode;
  /** true while the destructive request is in flight (confirm is disabled) */
  busy?: boolean;
  onConfirm: () => void;
  confirmLabel: string;
}) {
  return <ConfirmDialog {...props} destructive confirmLabel={confirmLabel} confirmIcon={<Trash2 size={13} />} />;
}
