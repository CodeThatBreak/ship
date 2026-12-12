import type { Repo } from '@/components/settings/context';
import { REPOSITORIES_ACTION } from '../constants/action';

/** Every user intent the repositories screen can dispatch — consumers (columns, toolbar, overlay) only ever call `onAction`. */
type EditAction = {
  type: typeof REPOSITORIES_ACTION.EDIT;
  payload: { repo: Repo };
};

type RequestDeleteAction = {
  type: typeof REPOSITORIES_ACTION.REQUEST_DELETE;
  payload: { repo: Repo };
};

type ConfirmDeleteAction = {
  type: typeof REPOSITORIES_ACTION.CONFIRM_DELETE;
  payload: { repo: Repo };
};

type SubmitEditorAction = {
  type: typeof REPOSITORIES_ACTION.SUBMIT_EDITOR;
};

type CloseDialogAction = {
  type: typeof REPOSITORIES_ACTION.CLOSE_DIALOG;
};

export type RepositoriesAction =
  | EditAction
  | RequestDeleteAction
  | ConfirmDeleteAction
  | SubmitEditorAction
  | CloseDialogAction;
