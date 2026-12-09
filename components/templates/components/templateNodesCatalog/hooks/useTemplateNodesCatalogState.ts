'use client';
import { useCallback, useState } from 'react';
import { TABLE_SCREEN_ACTION } from '@/components/shared/tableScreen/constants/action';
import type { TableScreenAction } from '@/components/shared/tableScreen/types/action';
import type { NodeRow } from '@/types/templates';
import { TEMPLATE_NODE_ACTION_ID, TEMPLATE_NODES_CATALOG_ACTION } from '../constants/action';
import { TEMPLATE_NODES_CATALOG_DIALOG_KIND } from '../constants';
import type { TemplateNodesCatalogAction } from '../types/action';
import type { TemplateNodesCatalogDialogState } from '../types';
import { useDeleteNode } from './useDeleteNode';

type TemplateNodesCatalogStateInput = {
  refreshAll: () => void;
};

/** The overlay dialogs owned directly by this hook (delete is derived from
 *  `useDeleteNode`'s pending node, like the gallery screen). */
type OverlayDialog =
  | { kind: typeof TEMPLATE_NODES_CATALOG_DIALOG_KIND.CONFIGURE; node: NodeRow | null }
  | null;

/**
 * State layer for the node-catalog screen: owns everything that is not
 * fetching — the search text, the delete mutation, the single open dialog
 * (create/configure), and the single `onAction` dispatch every consumer
 * (row actions, toolbar, overlay, and the table chrome) goes through — it
 * accepts both the catalog intents and the table intents it translates
 * (search, the new-node toolbar action, refresh/retry). The screen derives
 * rows and the error from the query it already owns.
 */
export function useTemplateNodesCatalogState({ refreshAll }: TemplateNodesCatalogStateInput) {
  const deleteNode = useDeleteNode();
  const [search, setSearch] = useState('');
  const [overlayDialog, setOverlayDialog] = useState<OverlayDialog>(null);

  const { requestDelete, confirm: confirmDelete, close: closeDelete } = deleteNode;

  const onAction = useCallback(
    (action: TemplateNodesCatalogAction | TableScreenAction<NodeRow>) => {
      switch (action.type) {
        case TEMPLATE_NODES_CATALOG_ACTION.CONFIGURE:
          setOverlayDialog({ kind: TEMPLATE_NODES_CATALOG_DIALOG_KIND.CONFIGURE, node: action.payload.node });
          return;
        case TEMPLATE_NODES_CATALOG_ACTION.REQUEST_DELETE:
          requestDelete(action.payload.node);
          return;
        case TEMPLATE_NODES_CATALOG_ACTION.CONFIRM_DELETE:
          confirmDelete(action.payload.node);
          return;
        case TEMPLATE_NODES_CATALOG_ACTION.CLOSE_DIALOG:
          closeDelete();
          setOverlayDialog(null);
          return;
        case TABLE_SCREEN_ACTION.SEARCH_CHANGED:
          setSearch(action.payload.value);
          return;
        case TABLE_SCREEN_ACTION.TOOLBAR_ACTION_CLICKED:
          if (action.payload.actionId === TEMPLATE_NODE_ACTION_ID.NEW_NODE) {
            setOverlayDialog({ kind: TEMPLATE_NODES_CATALOG_DIALOG_KIND.CONFIGURE, node: null });
          }
          return;
        case TABLE_SCREEN_ACTION.REFRESH:
        case TABLE_SCREEN_ACTION.RETRY:
          refreshAll();
          return;
      }
    },
    [requestDelete, confirmDelete, closeDelete, refreshAll]
  );

  let dialog: TemplateNodesCatalogDialogState = overlayDialog;
  if (deleteNode.pendingRow) {
    dialog = {
      kind: TEMPLATE_NODES_CATALOG_DIALOG_KIND.DELETE,
      node: deleteNode.pendingRow,
      busy: deleteNode.busy,
      errorMessage: deleteNode.errorMessage,
    };
  }

  return {
    search,
    dialog,

    deleteDisabled: deleteNode.isPending,

    onAction,
  };
}
