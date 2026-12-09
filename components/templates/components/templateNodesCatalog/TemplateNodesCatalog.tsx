'use client';
/**
 * Template Nodes — the shared node catalog (§8) — the page's island. The
 * page's Server Component prefetches the first paint's rows into TanStack
 * Query; data lives in `useTemplateNodesCatalogQuery` (fetching rows);
 * state and actions live in `useTemplateNodesCatalogState` (search, the
 * delete mutation, the open dialog) — and every consumer here (table
 * chrome, columns, overlay) only dispatches through its single `onAction`.
 * Built-in SDLC nodes are pinned first, then the reusable custom nodes;
 * built-ins are code-defined, so they carry no actions. The editor
 * palette's Library section renders exactly the custom rows managed here —
 * this page is their single authoring surface.
 */
import { useMemo } from 'react';
import { Plus } from 'lucide-react';
import { TableScreen } from '@/components/shared/tableScreen/TableScreen';
import { TABLE_SCREEN_HEADER_ACTION_VARIANT } from '@/components/shared/tableScreen/components/header/constants/header';
import type { NodeRow } from '@/types/templates';
import { TEMPLATE_NODES_CATALOG_EMPTY_MESSAGE } from './constants';
import { TEMPLATE_NODE_ACTION_ID } from './constants/action';
import { TemplateNodesCatalogOverlay } from './components/TemplateNodesCatalogOverlay';
import { useTemplateNodesCatalogState } from './hooks/useTemplateNodesCatalogState';
import { useTemplateNodesCatalogQuery } from './hooks/useTemplateNodesCatalogQuery';
import { nodeColumns } from './utils/nodeColumns';
import { nodesTableError } from './utils/nodesTableError';
import { visibleNodes } from './utils/nodeRows';

const nodeRowId = (n: NodeRow) => n.id;

export function TemplateNodesCatalog() {
  const { data, listError, loading, refreshing, refreshAll } = useTemplateNodesCatalogQuery();

  const { search, dialog, deleteDisabled, onAction } = useTemplateNodesCatalogState({ refreshAll });

  const rows = useMemo(() => visibleNodes(data, search), [data, search]);

  const error = useMemo(() => nodesTableError({ listError }), [listError]);

  const columns = useMemo(() => nodeColumns(onAction, { deleteDisabled }), [onAction, deleteDisabled]);

  const toolbar = useMemo(
    () => ({
      actions: [
        {
          id: TEMPLATE_NODE_ACTION_ID.NEW_NODE,
          label: 'New node',
          icon: <Plus size={13} />,
          variant: TABLE_SCREEN_HEADER_ACTION_VARIANT.BUTTON,
        },
      ],
      showRefresh: true,
      refreshing,
    }),
    [refreshing]
  );

  return (
    <>
      <TableScreen<NodeRow>
        title="Template nodes"
        description="Built-in SDLC nodes plus your reusable custom nodes. Every template's builder lists them under Library."
        search={{ value: search, placeholder: 'Search nodes…' }}
        toolbar={toolbar}
        columns={columns}
        rows={rows}
        getRowId={nodeRowId}
        loading={loading}
        error={error}
        emptyMessage={TEMPLATE_NODES_CATALOG_EMPTY_MESSAGE}
        onAction={onAction}
      />

      <TemplateNodesCatalogOverlay dialog={dialog} onAction={onAction} />
    </>
  );
}
