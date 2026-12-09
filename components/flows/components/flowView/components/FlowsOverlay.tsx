'use client';
import { Flag, Trash2 } from 'lucide-react';
import { ConfirmDialog } from '@/components/shared/ConfirmDialog';
import { FLOWS_DIALOG_KIND } from '../constants';
import { FLOWS_VIEW_ACTION } from '../constants/action';
import type { FlowsViewAction } from '../types/action';
import type { FlowsDialogState } from '../types';

/**
 * The flows screen's overlay: renders the single confirm dialog named by the
 * `dialog` state from `useFlowViewState` (delete vs finish, both over the
 * shared infra `ConfirmDialog`), or nothing when no dialog is open.
 * Confirm/close intents go back through the shared `onAction` dispatch.
 */
export function FlowsOverlay({
  dialog,
  onAction,
}: {
  dialog: FlowsDialogState;
  onAction: (action: FlowsViewAction) => void;
}) {
  if (!dialog) return null;

  const isDelete = dialog.kind === FLOWS_DIALOG_KIND.DELETE;
  const { flow } = dialog;

  return (
    <ConfirmDialog
      open
      busy={dialog.busy}
      errorMessage={dialog.errorMessage}
      destructive={isDelete}
      title={<>{isDelete ? 'Delete' : 'Finish'} flow for &quot;{flow.taskKey}&quot;?</>}
      description={
        isDelete
          ? 'The whole flow is removed: nodes, runs, comments and events. The local worktree (if any) is deleted too. This cannot be undone.'
          : "The flow is closed for good: it is marked finished and its local worktree (if any) is removed, like any finished flow's. A flow with a running node cannot be finished — stop the run first."
      }
      confirmLabel={isDelete ? 'Delete flow' : 'Mark finished'}
      confirmIcon={isDelete ? <Trash2 size={13} /> : <Flag size={13} />}
      onConfirm={() =>
        onAction({
          type: isDelete ? FLOWS_VIEW_ACTION.CONFIRM_DELETE : FLOWS_VIEW_ACTION.CONFIRM_FINISH,
          payload: { flow },
        })
      }
      onClose={() => onAction({ type: FLOWS_VIEW_ACTION.CLOSE_DIALOG, payload: {} })}
    />
  );
}
