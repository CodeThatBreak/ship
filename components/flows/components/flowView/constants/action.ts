/** User intents the flows screen dispatches through `useFlowViewState`'s `onAction` (see `types/action.ts`). */
export const FLOWS_VIEW_ACTION = {
  OPEN: 'open',
  REQUEST_DELETE: 'request-delete',
  REQUEST_FINISH: 'request-finish',
  CONFIRM_DELETE: 'confirm-delete',
  CONFIRM_FINISH: 'confirm-finish',
  CLOSE_DIALOG: 'close-dialog',
  CHANGE_VIEW: 'change-view',
  REFRESH: 'refresh',
} as const;
