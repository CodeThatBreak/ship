import type { TemplateRow } from '@/types/templates';
import { TEMPLATE_GALLERY_ACTION } from '../constants/action';

/** Every user intent the gallery screen can dispatch — consumers (columns, toolbar, overlay) only ever call `onAction`. */
type OpenAction = {
  type: typeof TEMPLATE_GALLERY_ACTION.OPEN;
  payload: { template: TemplateRow };
};

type DuplicateAction = {
  type: typeof TEMPLATE_GALLERY_ACTION.DUPLICATE;
  payload: { template: TemplateRow };
};

type RequestDeleteAction = {
  type: typeof TEMPLATE_GALLERY_ACTION.REQUEST_DELETE;
  payload: { template: TemplateRow };
};

type ConfirmDeleteAction = {
  type: typeof TEMPLATE_GALLERY_ACTION.CONFIRM_DELETE;
  payload: { template: TemplateRow };
};

type RequestWebhookPayloadAction = {
  type: typeof TEMPLATE_GALLERY_ACTION.REQUEST_WEBHOOK_PAYLOAD;
  payload: { template: TemplateRow };
};

type ImportedAction = {
  type: typeof TEMPLATE_GALLERY_ACTION.IMPORTED;
  payload: { id: string };
};

type CloseDialogAction = {
  type: typeof TEMPLATE_GALLERY_ACTION.CLOSE_DIALOG;
};

export type TemplateGalleryAction =
  | OpenAction
  | DuplicateAction
  | RequestDeleteAction
  | ConfirmDeleteAction
  | RequestWebhookPayloadAction
  | ImportedAction
  | CloseDialogAction;
