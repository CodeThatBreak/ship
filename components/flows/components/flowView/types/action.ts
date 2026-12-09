import type { FlowSummary } from '@/types/flows';
import { FLOWS_VIEW_ACTION } from '../constants/action';

/** Every user intent the flows screen can dispatch — consumers (columns, toolbar, overlay) only ever call `onAction`. */
type OpenAction = {
  type: typeof FLOWS_VIEW_ACTION.OPEN;
  payload: { flow: FlowSummary };
};

type RequestDeleteAction = {
  type: typeof FLOWS_VIEW_ACTION.REQUEST_DELETE;
  payload: { flow: FlowSummary };
};

type RequestFinishAction = {
  type: typeof FLOWS_VIEW_ACTION.REQUEST_FINISH;
  payload: { flow: FlowSummary };
};

type ConfirmDeleteAction = {
  type: typeof FLOWS_VIEW_ACTION.CONFIRM_DELETE;
  payload: { flow: FlowSummary };
};

type ConfirmFinishAction = {
  type: typeof FLOWS_VIEW_ACTION.CONFIRM_FINISH;
  payload: { flow: FlowSummary };
};

type CloseDialogAction = {
  type: typeof FLOWS_VIEW_ACTION.CLOSE_DIALOG;
  payload: Record<string, never>;
};

type ChangeViewAction = {
  type: typeof FLOWS_VIEW_ACTION.CHANGE_VIEW;
  payload: { viewId: string };
};

type RefreshAction = {
  type: typeof FLOWS_VIEW_ACTION.REFRESH;
  payload: Record<string, never>;
};

export type FlowsViewAction =
  | OpenAction
  | RequestDeleteAction
  | RequestFinishAction
  | ConfirmDeleteAction
  | ConfirmFinishAction
  | CloseDialogAction
  | ChangeViewAction
  | RefreshAction;
