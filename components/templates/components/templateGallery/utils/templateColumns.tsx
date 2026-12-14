'use client';
import { Copy, Download, Eye, Pencil, Trash2, Webhook } from 'lucide-react';
import { DataTableActionsCell } from '@/components/shared/dataTable/DataTableActionsCell';
import type { DataTableAction } from '@/components/shared/dataTable/types';
import { SummaryCell } from '@/components/shared/tableScreen/cells/SummaryCell';
import type { TableScreenColumn } from '@/components/shared/tableScreen/types';
import type { TemplateRow } from '@/types/templates';
import { TemplateNameCell } from '../components/cellRenderers/TemplateNameCell';
import { TemplateNodeCountBadge } from '../components/cellRenderers/TemplateNodeCountBadge';
import { TemplateTriggerBadge } from '../components/cellRenderers/TemplateTriggerBadge';
import { TemplateTypeBadge } from '../components/cellRenderers/TemplateTypeBadge';
import { TemplateUpdatedCell } from '../components/cellRenderers/TemplateUpdatedCell';
import { TEMPLATE_GALLERY_ACTION } from '../constants/action';
import type { TemplateGalleryAction } from '../types/action';
import { templateTriggerLabel } from './templateRows';

/**
 * Row actions for one template row — the actions cell renders the first
 * action as an upfront button and any further ones in a ⋯ menu (built-ins
 * are read-only, so they carry no Delete and a "Preview" open). Every
 * intent dispatches through the shared `onAction`.
 */
function templateRowActions(
  t: TemplateRow,
  onAction: (action: TemplateGalleryAction) => void,
  disabled: { duplicateDisabled: boolean; deleteDisabled: boolean }
): DataTableAction<TemplateRow>[] {
  const builtin = Boolean(t.isBuiltin);
  const actions: DataTableAction<TemplateRow>[] = [
    {
      label: builtin ? 'Preview' : 'Open',
      icon: builtin ? <Eye size={13} /> : <Pencil size={13} />,
      onSelect: () => onAction({ type: TEMPLATE_GALLERY_ACTION.OPEN, payload: { template: t } }),
    },
    {
      label: 'Duplicate',
      icon: <Copy size={13} />,
      disabled: disabled.duplicateDisabled,
      onSelect: () => onAction({ type: TEMPLATE_GALLERY_ACTION.DUPLICATE, payload: { template: t } }),
    },
    {
      label: 'Copy webhook payload',
      icon: <Webhook size={13} />,
      title: 'Copy webhook payload. Pick the repo + harness the delivery pins',
      onSelect: () => onAction({ type: TEMPLATE_GALLERY_ACTION.REQUEST_WEBHOOK_PAYLOAD, payload: { template: t } }),
    },
    {
      label: 'Export YAML',
      icon: <Download size={13} />,
      href: () => `/api/templates/${t.id}/export`,
    },
  ];
  if (!builtin) {
    actions.push({
      label: 'Delete',
      icon: <Trash2 size={13} />,
      destructive: true,
      disabled: disabled.deleteDisabled,
      onSelect: () => onAction({ type: TEMPLATE_GALLERY_ACTION.REQUEST_DELETE, payload: { template: t } }),
    });
  }
  return actions;
}

/**
 * Column contract for the gallery table: Template | Description | Type |
 * Trigger | Nodes | Updated | actions. Gallery-specific renderers live in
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
export function templateColumns(
  onAction: (action: TemplateGalleryAction) => void,
  disabled: { duplicateDisabled: boolean; deleteDisabled: boolean }
): TableScreenColumn<TemplateRow>[] {
  return [
    {
      id: 'name',
      header: 'Template',
      width: 320,
      skeletonClassName: 'w-64',
      cellRenderer: ({ row: t }) => <TemplateNameCell id={t.id} name={t.name} />,
    },
    {
      id: 'description',
      header: 'Description',
      width: 560,
      skeletonClassName: 'w-64',
      cellRenderer: ({ row: t }) => <SummaryCell value={t.description ?? ''} />,
    },
    {
      id: 'type',
      header: 'Type',
      width: 120,
      skeletonClassName: 'w-20',
      cellRenderer: ({ row: t }) => <TemplateTypeBadge isBuiltin={t.isBuiltin} />,
    },
    {
      id: 'trigger',
      header: 'Trigger',
      width: 152,
      skeletonClassName: 'w-24',
      cellRenderer: ({ row: t }) => <TemplateTriggerBadge label={templateTriggerLabel(t)} />,
    },
    {
      id: 'nodes',
      header: 'Nodes',
      width: 112,
      skeletonClassName: 'w-20',
      cellRenderer: ({ row: t }) => <TemplateNodeCountBadge nodeCount={t.nodeCount} />,
    },
    {
      id: 'updated',
      header: 'Updated',
      width: 144,
      skeletonClassName: 'w-28',
      cellRenderer: ({ row: t }) => <TemplateUpdatedCell updatedAt={t.updatedAt} />,
    },
    {
      id: 'actions',
      header: <span className="sr-only">Actions</span>,
      width: 96,
      cellClassName: 'text-right',
      skeletonClassName: 'w-8',
      cellRenderer: ({ row: t }) => (
        <DataTableActionsCell row={t} actions={templateRowActions(t, onAction, disabled)} primaryIconOnly />
      ),
    },
  ];
}
