'use client';
import { Settings2, Trash2 } from 'lucide-react';
import { DataTableActionsCell } from '@/components/shared/dataTable/DataTableActionsCell';
import type { DataTableAction } from '@/components/shared/dataTable/types';
import { SummaryCell } from '@/components/shared/tableScreen/cells/SummaryCell';
import type { TableScreenColumn } from '@/components/shared/tableScreen/types';
import type { NodeRow } from '@/types/templates';
import { NodeKindCell } from '../components/cellRenderers/NodeKindCell';
import { NodeNameCell } from '../components/cellRenderers/NodeNameCell';
import { NodeScopeBadge } from '../components/cellRenderers/NodeScopeBadge';
import { NodeUpdatedCell } from '../components/cellRenderers/NodeUpdatedCell';
import { TEMPLATE_NODES_CATALOG_ACTION } from '../constants/action';
import type { TemplateNodesCatalogAction } from '../types/action';

/**
 * Row actions for one node row — built-ins are code-defined and carry none;
 * the actions cell renders "Configure" upfront and pushes Delete into the
 * ⋯ menu. Every intent dispatches through the shared `onAction`.
 */
function nodeRowActions(
  n: NodeRow,
  onAction: (action: TemplateNodesCatalogAction) => void,
  disabled: { deleteDisabled: boolean }
): DataTableAction<NodeRow>[] {
  if (n.isBuiltin) return [];
  return [
    {
      label: 'Configure',
      icon: <Settings2 size={13} />,
      onSelect: () => onAction({ type: TEMPLATE_NODES_CATALOG_ACTION.CONFIGURE, payload: { node: n } }),
    },
    {
      label: 'Delete',
      icon: <Trash2 size={13} />,
      destructive: true,
      disabled: disabled.deleteDisabled,
      onSelect: () => onAction({ type: TEMPLATE_NODES_CATALOG_ACTION.REQUEST_DELETE, payload: { node: n } }),
    },
  ];
}

/**
 * Column contract for the catalog table: Node | Description | Kind | Scope
 * | Updated | actions. Catalog-specific renderers live in
 * `../components/cellRenderers`. Row actions render through the shared
 * actions cell (the first action upfront, the rest in the ⋯ menu). All
 * intents dispatch through the screen's single `onAction`.
 *
 * Every column carries an explicit `width`: the shared table uses auto
 * layout, which sizes columns from their widest visible cell — a search
 * that narrows the rows would shrink width-less columns to their header
 * labels and jump when rows return. The widths are preferred widths in
 * auto layout, so a wider-than-typical cell can still expand its column,
 * but typical content fits. Description renders through the standard
 * `SummaryCell`, with its width (560) set once here on the column rather
 * than repeated in every cell.
 */
export function nodeColumns(
  onAction: (action: TemplateNodesCatalogAction) => void,
  disabled: { deleteDisabled: boolean }
): TableScreenColumn<NodeRow>[] {
  return [
    {
      id: 'name',
      header: 'Node',
      width: 320,
      skeletonClassName: 'w-64',
      cellRenderer: ({ row: n }) => <NodeNameCell icon={n.icon} kind={n.kind} nodeKey={n.key} name={n.name} />,
    },
    {
      id: 'description',
      header: 'Description',
      width: 560,
      skeletonClassName: 'w-64',
      cellRenderer: ({ row: n }) => <SummaryCell value={n.description ?? ''} />,
    },
    {
      id: 'kind',
      header: 'Kind',
      width: 112,
      skeletonClassName: 'w-20',
      cellRenderer: ({ row: n }) => <NodeKindCell kind={n.kind} />,
    },
    {
      id: 'scope',
      header: 'Scope',
      width: 152,
      skeletonClassName: 'w-20',
      cellRenderer: ({ row: n }) => <NodeScopeBadge isBuiltin={n.isBuiltin} isLocal={n.isLocal} />,
    },
    {
      id: 'updated',
      header: 'Updated',
      width: 160,
      skeletonClassName: 'w-28',
      cellRenderer: ({ row: n }) => <NodeUpdatedCell version={n.version} updatedAt={n.updatedAt} />,
    },
    {
      id: 'actions',
      header: <span className="sr-only">Actions</span>,
      width: 96,
      cellClassName: 'text-right',
      skeletonClassName: 'w-8',
      cellRenderer: ({ row: n }) => (
        <DataTableActionsCell row={n} actions={nodeRowActions(n, onAction, disabled)} primaryIconOnly />
      ),
    },
  ];
}
