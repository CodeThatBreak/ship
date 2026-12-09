'use client';
/**
 * Template Nodes — the shared node catalog (§8) — the page's island. The
 * page's Server Component passed the first paint's rows in
 * (`initialNodes`); this container hydrates them into TanStack Query and
 * owns the interactivity: one `TableScreen` over `node_templates` (built-in
 * SDLC nodes pinned first, then the reusable custom nodes), "New node",
 * Configure (the schema-driven dialog) and Delete with the styled confirm —
 * the server refuses rows still referenced by template nodes, and that
 * error surfaces here. Built-ins are code-defined, so they carry no actions.
 * The editor palette's Library section renders exactly the custom rows
 * managed here — this page is their single authoring surface.
 */
import { useMemo, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Plus, Settings2, Trash2 } from 'lucide-react';
import { ConfirmDeleteDialog } from '@/components/shared/ConfirmDeleteDialog';
import { TableScreen, type TableScreenProps } from '@/components/shared/tableScreen/TableScreen';
import { TABLE_SCREEN_ACTION } from '@/components/shared/tableScreen/constants/action';
import type { TableScreenAction } from '@/components/shared/tableScreen/types/action';
import { TABLE_SCREEN_HEADER_ACTION_VARIANT } from '@/components/shared/tableScreen/components/header/constants/header';
import type { DataTableAction } from '@/components/shared/dataTable/types';
import { queryKeys } from '@/constants/queryKeys';
import { apiFetch } from '@/hooks/localApiToken';
import { useNodeList } from './hooks/useNodeList';
import { buildNodeColumns } from './components/NodeColumns';
import { NodeConfigureDialog } from './components/NodeConfigureDialog';
import { TEMPLATE_NODE_ACTION_ID } from './constants';
import { matchesNodeSearch, sortNodes } from './utils/nodeRows';
import type { NodeRow } from './types';

/** null = dialog closed; a row = configure it; `{ node: null }` = create */
type Editing = { node: NodeRow | null } | null;

const nodeRowId = (n: NodeRow) => n.id;

export function TemplateNodesCatalog() {
  const queryClient = useQueryClient();
  const invalidate = () => void queryClient.invalidateQueries({ queryKey: queryKeys.nodeTemplates });

  const [search, setSearch] = useState('');
  const [pageError, setPageError] = useState<string | null>(null);
  const [editing, setEditing] = useState<Editing>(null);
  /** the node behind the styled delete confirm */
  const [pendingDelete, setPendingDelete] = useState<NodeRow | null>(null);

  // the server-hydrated list — every mutation invalidates this key and the
  // refetch runs through /api/node-templates
  const nodesQuery = useNodeList();

  /** The confirm's destructive action: delete, then refresh (the server
   *  refuses rows still referenced by template nodes — surface that). */
  const removeMutation = useMutation({
    mutationFn: async (n: NodeRow) => {
      const res = await apiFetch(`/api/node-templates/${n.id}`, { method: 'DELETE' });
      const payload = (await res.json().catch(() => null)) as { error?: string } | null;
      if (!res.ok || payload?.error) {
        throw new Error(payload?.error ?? `Request failed (${res.status})`);
      }
    },
    onMutate: () => setPageError(null),
    onError: e => setPageError(e.message),
    onSettled: invalidate,
  });

  // row actions — built-ins are code-defined and carry none; the actions
  // cell renders "Configure" upfront and pushes Delete into the ⋯ menu
  const getActions = (n: NodeRow): DataTableAction<NodeRow>[] =>
    n.isBuiltin
      ? []
      : [
          {
            label: 'Configure',
            icon: <Settings2 size={13} />,
            onSelect: () => setEditing({ node: n }),
          },
          {
            label: 'Delete',
            icon: <Trash2 size={13} />,
            destructive: true,
            disabled: removeMutation.isPending && removeMutation.variables?.id === n.id,
            onSelect: () => setPendingDelete(n),
          },
        ];

  const rows = useMemo(
    () => sortNodes((nodesQuery.data ?? []).filter(n => matchesNodeSearch(n, search))),
    [nodesQuery.data, search]
  );
  const columns = buildNodeColumns(getActions);

  const loadError = nodesQuery.isError
    ? `Failed to load template nodes${nodesQuery.error?.message ? `: ${nodesQuery.error.message}` : ''}. Showing possibly stale rows.`
    : null;
  const errorMessage = [loadError, pageError].filter(Boolean).join(' ');
  // Every table interaction lands here; unmatched action ids fall through.
  const onTableAction = (action: TableScreenAction<NodeRow>) => {
    switch (action.type) {
      case TABLE_SCREEN_ACTION.SEARCH_CHANGED:
        setSearch(action.payload.value);
        return;
      case TABLE_SCREEN_ACTION.TOOLBAR_ACTION_CLICKED:
        if (action.payload.actionId === TEMPLATE_NODE_ACTION_ID.NEW_NODE) setEditing({ node: null });
        return;
      case TABLE_SCREEN_ACTION.REFRESH:
      case TABLE_SCREEN_ACTION.RETRY:
        void nodesQuery.refetch();
        return;
      default:
        return;
    }
  };

  const error: TableScreenProps<NodeRow>['error'] = errorMessage
    ? {
        title: loadError ? 'Could not load template nodes' : 'Action failed',
        message: errorMessage,
        retryable: Boolean(loadError),
      }
    : undefined;

  return (
    <>
      <TableScreen<NodeRow>
        title="Template nodes"
        description="Built-in SDLC nodes plus your reusable custom nodes. Every template's builder lists them under Library."
        search={{ value: search, placeholder: 'Search nodes…' }}
        toolbar={{
          actions: [
            {
              id: TEMPLATE_NODE_ACTION_ID.NEW_NODE,
              label: 'New node',
              icon: <Plus size={13} />,
              variant: TABLE_SCREEN_HEADER_ACTION_VARIANT.BUTTON,
            },
          ],
          showRefresh: true,
          refreshing: nodesQuery.isFetching,
        }}
        onAction={onTableAction}
        columns={columns}
        rows={rows}
        getRowId={nodeRowId}
        loading={nodesQuery.isPending}
        error={error}
        emptyMessage="No nodes yet. Add one to make it available in every template's builder."
      />

      {/* create / configure dialog: identity + the kind's definition */}
      {editing && <NodeConfigureDialog node={editing.node} onClose={() => setEditing(null)} />}

      {/* delete confirm: styled confirm dialog, not the native confirm() */}
      <ConfirmDeleteDialog
        open={pendingDelete != null}
        onClose={() => setPendingDelete(null)}
        title={`Delete node "${pendingDelete?.name ?? ''}"?`}
        description="The node disappears from every template's Library. Nodes still placed in templates can't be deleted. Remove them there first."
        busy={pendingDelete != null && removeMutation.isPending && removeMutation.variables?.id === pendingDelete.id}
        confirmLabel="Delete node"
        onConfirm={() => pendingDelete && removeMutation.mutate(pendingDelete)}
      />
    </>
  );
}
