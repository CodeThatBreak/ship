import { Copy, Download, Eye, Pencil, Trash2, Webhook } from 'lucide-react';
import type { DataTableAction } from '@/components/shared/dataTable/types';
import type { TemplateRow } from '../types';

/** Row actions for one template — DataTable renders the first upfront and
 *  pushes the rest into the ⋯ overflow menu (built-ins are read-only, so
 *  they carry no Delete and a "Preview" open). */
export function getTemplateActions(
  t: TemplateRow,
  ctx: {
    busyDuplicate: boolean;
    busyDelete: boolean;
    onOpen: () => void;
    onDuplicate: () => void;
    onPickPayload: () => void;
    onPickDelete: () => void;
  }
): DataTableAction<TemplateRow>[] {
  const builtin = Boolean(t.isBuiltin);
  return [
    {
      label: builtin ? 'Preview' : 'Open',
      icon: builtin ? <Eye size={13} /> : <Pencil size={13} />,
      onSelect: ctx.onOpen,
    },
    {
      label: 'Duplicate',
      icon: <Copy size={13} />,
      disabled: ctx.busyDuplicate,
      onSelect: ctx.onDuplicate,
    },
    {
      label: 'Copy webhook payload',
      icon: <Webhook size={13} />,
      title: 'Copy webhook payload. Pick the repo + harness the delivery pins',
      onSelect: ctx.onPickPayload,
    },
    {
      label: 'Export YAML',
      icon: <Download size={13} />,
      href: () => `/api/templates/${t.id}/export`,
    },
    ...(builtin
      ? []
      : [
          {
            label: 'Delete',
            icon: <Trash2 size={13} />,
            destructive: true,
            disabled: ctx.busyDelete,
            onSelect: ctx.onPickDelete,
          } satisfies DataTableAction<TemplateRow>,
        ]),
  ];
}
