'use client';
import { ConfirmDeleteDialog } from '@/components/shared/ConfirmDeleteDialog';
import { REPOSITORIES_DIALOG_KIND } from '../constants';
import { REPOSITORIES_ACTION } from '../constants/action';
import type { RepositoriesAction } from '../types/action';
import type { RepositoriesDialogState, RepositoriesEditorState } from '../types';
import { RepoOverlayPage } from './RepoOverlayPage';

/**
 * The repositories screen's overlay: renders the single dialog named by
 * the `dialog` state from `useRepositoriesState` — the add/edit form as a
 * full-page overlay, or the remove confirm modal — or nothing when no
 * dialog is open. Confirm/submit/close intents go back through the shared
 * `onAction` dispatch.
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
      <RepoOverlayPage
        repoName={dialog.repo?.name ?? null}
        editor={editor}
        onClose={() => onAction({ type: REPOSITORIES_ACTION.CLOSE_DIALOG })}
        onSubmit={() => onAction({ type: REPOSITORIES_ACTION.SUBMIT_EDITOR })}
      />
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
