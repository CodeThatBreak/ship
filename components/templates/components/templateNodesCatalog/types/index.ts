import type { NodeRow } from '@/types/templates';
import { TEMPLATE_NODES_CATALOG_DIALOG_KIND } from '../constants';

/** The single dialog currently open (`null` = none). Renders via `TemplateNodesCatalogOverlay`. */
export type TemplateNodesCatalogDialogState =
  | {
      kind: typeof TEMPLATE_NODES_CATALOG_DIALOG_KIND.DELETE;
      node: NodeRow;
      busy: boolean;
      errorMessage: string | null;
    }
  | {
      kind: typeof TEMPLATE_NODES_CATALOG_DIALOG_KIND.CONFIGURE;
      /** the stored row being configured — null = a create */
      node: NodeRow | null;
    }
  | null;
