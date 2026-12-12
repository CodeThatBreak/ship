/** User intents the repositories screen dispatches through `useRepositoriesState`'s `onAction` (see `types/action.ts`). */
export const REPOSITORIES_ACTION = {
  EDIT: 'edit',
  REQUEST_DELETE: 'request-delete',
  CONFIRM_DELETE: 'confirm-delete',
  SUBMIT_EDITOR: 'submit-editor',
  CLOSE_DIALOG: 'close-dialog',
} as const;

/** Ids of the repositories screen's toolbar actions, matched in its `onAction`. */
export const REPOSITORY_ACTION_ID = {
  ADD_REPO: 'add-repo',
} as const;
