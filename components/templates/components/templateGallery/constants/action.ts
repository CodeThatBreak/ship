/** User intents the gallery screen dispatches through `useTemplateGalleryState`'s `onAction` (see `types/action.ts`). */
export const TEMPLATE_GALLERY_ACTION = {
  OPEN: 'open',
  DUPLICATE: 'duplicate',
  REQUEST_DELETE: 'request-delete',
  CONFIRM_DELETE: 'confirm-delete',
  REQUEST_WEBHOOK_PAYLOAD: 'request-webhook-payload',
  IMPORTED: 'imported',
  CLOSE_DIALOG: 'close-dialog',
} as const;

/** Ids of the gallery's header/toolbar actions, matched in its `onAction`. */
export const TEMPLATE_GALLERY_ACTION_ID = {
  TEMPLATE_NODES: 'template-nodes',
  IMPORT: 'import',
  CREATE: 'create',
} as const;
