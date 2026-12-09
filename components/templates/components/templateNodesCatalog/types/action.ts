import type { NodeRow } from '@/types/templates';
import { TEMPLATE_NODES_CATALOG_ACTION } from '../constants/action';

/** Every user intent the node-catalog screen can dispatch — consumers (columns, toolbar, overlay) only ever call `onAction`. */
type ConfigureAction = {
  type: typeof TEMPLATE_NODES_CATALOG_ACTION.CONFIGURE;
  payload: { node: NodeRow };
};

type RequestDeleteAction = {
  type: typeof TEMPLATE_NODES_CATALOG_ACTION.REQUEST_DELETE;
  payload: { node: NodeRow };
};

type ConfirmDeleteAction = {
  type: typeof TEMPLATE_NODES_CATALOG_ACTION.CONFIRM_DELETE;
  payload: { node: NodeRow };
};

type CloseDialogAction = {
  type: typeof TEMPLATE_NODES_CATALOG_ACTION.CLOSE_DIALOG;
};

export type TemplateNodesCatalogAction = ConfigureAction | RequestDeleteAction | ConfirmDeleteAction | CloseDialogAction;
