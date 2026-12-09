/** User intents the node-catalog screen dispatches through `useTemplateNodesCatalogState`'s `onAction` (see `types/action.ts`). */
export const TEMPLATE_NODES_CATALOG_ACTION = {
  CONFIGURE: 'configure',
  REQUEST_DELETE: 'request-delete',
  CONFIRM_DELETE: 'confirm-delete',
  CLOSE_DIALOG: 'close-dialog',
} as const;

/** Ids of the node catalog's toolbar actions, matched in its `onAction`. */
export const TEMPLATE_NODE_ACTION_ID = {
  NEW_NODE: 'new-node',
} as const;
