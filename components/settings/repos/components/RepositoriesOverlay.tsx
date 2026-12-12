'use client';
import { ConfirmDeleteDialog } from '@/components/shared/ConfirmDeleteDialog';
import { REPOSITORIES_DIALOG_KIND, REPO_MODAL_TITLE } from '../constants';
import { REPOSITORIES_ACTION } from '../constants/action';
import type { RepositoriesAction } from '../types/action';
import type { RepositoriesDialogState, RepositoriesEditorState } from '../types';
import { RepoForm } from './RepoForm';
import { RepoModal } from './RepoModal';

/**
 * The repositories screen's overlay: renders the single dialog named by
 * the `dialog` state from `useRepositoriesState` (add/edit form or the
 * remove confirm), or nothing when no dialog is open. Confirm/submit/
 * close intents go back through the shared `onAction` dispatch.
 */
export function RepositoriesOverlay({
  dialog,
  editor,
  onAction,
}: {
  dialog: RepositoriesDialogState;
  editor: RepositoriesEditorState;
  onAction: (action: RepositoriesAction) => void;
}) {
  if (!dialog) return null;

  if (dialog.kind === REPOSITORIES_DIALOG_KIND.EDITOR) {
    return (
      <RepoModal
        open
        onClose={() => onAction({ type: REPOSITORIES_ACTION.CLOSE_DIALOG })}
        title={dialog.repo ? REPO_MODAL_TITLE.EDIT : REPO_MODAL_TITLE.ADD}
        submitLabel={dialog.repo ? 'Save changes' : 'Add repo'}
        canSubmit={editor.canSubmit}
        submitting={editor.submitting}
        onSubmit={() => onAction({ type: REPOSITORIES_ACTION.SUBMIT_EDITOR })}
      >
        <RepoForm form={editor.form} setField={editor.setField} detected={editor.detected} />
      </RepoModal>
    );
  }

  const { repo } = dialog;
  return (
    <ConfirmDeleteDialog
      open
      onClose={() => onAction({ type: REPOSITORIES_ACTION.CLOSE_DIALOG })}
      title={`Remove repo "${repo.name}"?`}
      description="The registry entry is deleted. Running flows keep their snapshot; new flows won't offer this repo."
      busy={dialog.busy}
      confirmLabel="Remove repo"
      onConfirm={() => onAction({ type: REPOSITORIES_ACTION.CONFIRM_DELETE, payload: { repo } })}
    />
  );
}
