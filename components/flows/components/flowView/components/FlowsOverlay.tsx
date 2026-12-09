'use client';
import type { FlowSummary } from '@/types/flows';
import { DeleteFlowDialog } from './DeleteFlowDialog';
import { FinishFlowDialog } from './FinishFlowDialog';
import { FLOWS_DIALOG_KIND } from '../constants';
import { FLOWS_VIEW_ACTION } from '../constants/action';
import type { FlowsViewAction } from '../types/action';
import type { FlowsDialogState } from '../types';

/**
 * The flows screen's overlay: renders the single confirm dialog named by the
 * `dialog` state from `useFlowViewState` (delete vs finish), or nothing when no
 * dialog is open. Confirm/close intents go back through the shared
 * `onAction` dispatch.
 */
export function FlowsOverlay({
  dialog,
  onAction,
}: {
  dialog: FlowsDialogState;
  onAction: (action: FlowsViewAction) => void;
}) {
  if (!dialog) return null;

  const onConfirm = (flow: FlowSummary) =>
    onAction(
      dialog.kind === FLOWS_DIALOG_KIND.DELETE
        ? { type: FLOWS_VIEW_ACTION.CONFIRM_DELETE, payload: { flow } }
        : { type: FLOWS_VIEW_ACTION.CONFIRM_FINISH, payload: { flow } }
    );
  const onClose = () => onAction({ type: FLOWS_VIEW_ACTION.CLOSE_DIALOG, payload: {} });

  if (dialog.kind === FLOWS_DIALOG_KIND.DELETE) {
    return (
      <DeleteFlowDialog
        flow={dialog.flow}
        busy={dialog.busy}
        errorMessage={dialog.errorMessage}
        onConfirm={onConfirm}
        onClose={onClose}
      />
    );
  }
  return (
    <FinishFlowDialog
      flow={dialog.flow}
      busy={dialog.busy}
      errorMessage={dialog.errorMessage}
      onConfirm={onConfirm}
      onClose={onClose}
    />
  );
}
