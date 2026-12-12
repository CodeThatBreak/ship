'use client';
import { useCallback, useDeferredValue, useState } from 'react';
import { TABLE_SCREEN_ACTION } from '@/components/shared/tableScreen/constants/action';
import type { TableScreenAction } from '@/components/shared/tableScreen/types/action';
import type { Repo } from '@/components/settings/context';
import { useSettingsPageError } from '../../hooks/useSettingsPageError';
import { REPOSITORIES_ACTION, REPOSITORY_ACTION_ID } from '../constants/action';
import { REPOSITORIES_DIALOG_KIND } from '../constants';
import type { RepositoriesAction } from '../types/action';
import type { RepositoriesDialogState, RepositoriesEditorState } from '../types';
import { buildRepoSavePayload } from '../utils/repoSavePayload';
import { useDetectedPolicy } from './useDetectedPolicy';
import { useRepoForm } from './useRepoForm';
import { useDeleteRepo, useSaveRepo } from './useRepoMutations';

type RepositoriesStateInput = {
  refreshAll: () => void;
};

/** The editor dialog owned directly by this hook (delete is derived from
 *  the pending-delete repo, like the node-catalog screen). */
type OverlayDialog = {
  kind: typeof REPOSITORIES_DIALOG_KIND.EDITOR;
  repo: Repo | null;
} | null;

/**
 * State layer for the repositories screen: owns everything that is not
 * fetching — the search text, the scoped action error, the add/edit form
 * (loaded/reset per open, with its detected policy), the save/remove
 * mutations, the single open dialog, and the single `onAction` dispatch
 * every consumer (row actions, toolbar, overlay, and the table chrome)
 * goes through — it accepts both the repositories intents and the table
 * intents it translates (search, the add-repo toolbar action, row click
 * = edit, refresh/retry). The screen derives rows and the error from the
 * query it already owns.
 */
export function useRepositoriesState({ refreshAll }: RepositoriesStateInput) {
  const [search, setSearch] = useState('');
  const [editorDialog, setEditorDialog] = useState<OverlayDialog>(null);
  const [pendingDelete, setPendingDelete] = useState<Repo | null>(null);
  const { state: formState, touchedPolicy, setField, loadRepo, reset } = useRepoForm();
  const { mutate: saveRepo, isPending: savePending } = useSaveRepo();
  const { mutate: deleteRepo, isPending: deletePending } = useDeleteRepo();
  const { actionError, reportError, clearError } = useSettingsPageError();

  const deferredPath = useDeferredValue(formState.localPath);
  const detected = useDetectedPolicy(deferredPath, editorDialog !== null);

  const openEditor = useCallback(
    (repo: Repo | null) => {
      if (repo) {
        loadRepo(repo);
      } else {
        reset();
      }
      setEditorDialog({ kind: REPOSITORIES_DIALOG_KIND.EDITOR, repo });
    },
    [loadRepo, reset]
  );

  const closeDialogs = useCallback(() => {
    reset();
    setEditorDialog(null);
    setPendingDelete(null);
  }, [reset]);

  const onAction = useCallback(
    (action: RepositoriesAction | TableScreenAction<Repo>) => {
      switch (action.type) {
        case REPOSITORIES_ACTION.EDIT:
          openEditor(action.payload.repo);
          return;
        case TABLE_SCREEN_ACTION.ROW_CLICKED:
          openEditor(action.payload.row);
          return;
        case REPOSITORIES_ACTION.REQUEST_DELETE:
          setPendingDelete(action.payload.repo);
          return;
        case REPOSITORIES_ACTION.CONFIRM_DELETE:
          deleteRepo(action.payload.repo.id, {
            onSuccess: () => {
              setPendingDelete(null);
              clearError();
            },
            onError: e => reportError(e.message),
          });
          return;
        case REPOSITORIES_ACTION.SUBMIT_EDITOR: {
          const payload = buildRepoSavePayload(formState, touchedPolicy, editorDialog?.repo?.id ?? null);
          saveRepo(payload, {
            onSuccess: () => {
              closeDialogs();
              clearError();
            },
            onError: e => reportError(e.message),
          });
          return;
        }
        case REPOSITORIES_ACTION.CLOSE_DIALOG:
          closeDialogs();
          return;
        case TABLE_SCREEN_ACTION.SEARCH_CHANGED:
          setSearch(action.payload.value);
          return;
        case TABLE_SCREEN_ACTION.TOOLBAR_ACTION_CLICKED:
          if (action.payload.actionId === REPOSITORY_ACTION_ID.ADD_REPO) {
            openEditor(null);
          }
          return;
        case TABLE_SCREEN_ACTION.REFRESH:
        case TABLE_SCREEN_ACTION.RETRY:
          refreshAll();
          return;
      }
    },
    [
      openEditor,
      closeDialogs,
      deleteRepo,
      saveRepo,
      formState,
      touchedPolicy,
      editorDialog,
      clearError,
      reportError,
      refreshAll,
    ]
  );

  let dialog: RepositoriesDialogState = editorDialog;
  if (pendingDelete) {
    dialog = {
      kind: REPOSITORIES_DIALOG_KIND.DELETE,
      repo: pendingDelete,
      busy: deletePending,
    };
  }

  const editor: RepositoriesEditorState = {
    form: formState,
    setField,
    detected,
    submitting: savePending,
    canSubmit: Boolean(formState.name && formState.cloudUrl),
  };

  return {
    search,
    dialog,
    editor,

    deleteDisabled: deletePending,
    actionError,

    onAction,
  };
}
