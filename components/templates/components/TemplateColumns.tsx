import Link from 'next/link';
import { Workflow } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { DataTableActionsCell } from '@/components/shared/dataTable/DataTableActionsCell';
import type { DataTableAction } from '@/components/shared/dataTable/types';
import type { TableScreenColumn } from '@/components/shared/tableScreen/types';
import { fmtDate } from '@/lib/format';
import { nodeCountLabel } from '../constants';
import { templateTriggerLabel } from '../utils/templateRows';
import type { TemplateRow } from '../types';

/**
 * The gallery's table columns. Row actions render through the shared actions
 * cell (first action upfront, the rest in the ⋯ menu).
 */
export function buildTemplateColumns(
  getActions: (template: TemplateRow) => DataTableAction<TemplateRow>[]
): TableScreenColumn<TemplateRow>[] {
  return [
    {
      id: 'name',
      header: 'Template',
      skeletonClassName: 'w-64',
      cellRenderer: ({ row: t }) => (
        <div className="min-w-[220px] max-w-[420px]">
          <Link href={`/templates/${t.id}`} className="group/name flex min-w-0 items-center gap-2">
            <span className="inline-grid size-6 shrink-0 place-items-center rounded-lg bg-muted text-muted-foreground">
              <Workflow size={12} />
            </span>
            <span className="truncate text-[13px] font-medium group-hover/name:underline">{t.name}</span>
          </Link>
        </div>
      ),
    },
    {
      id: 'description',
      header: 'Description',
      skeletonClassName: 'w-64',
      cellRenderer: ({ row: t }) => (
        <p className="m-0 max-w-[420px] truncate text-[12px] text-muted-foreground">{t.description || '—'}</p>
      ),
    },
    {
      id: 'type',
      header: 'Type',
      skeletonClassName: 'w-20',
      cellRenderer: ({ row: t }) =>
        Boolean(t.isBuiltin) ? (
          <Badge className="bg-info/10 text-info">built-in</Badge>
        ) : (
          <Badge variant="outline">custom</Badge>
        ),
    },
    {
      id: 'trigger',
      header: 'Trigger',
      skeletonClassName: 'w-24',
      cellRenderer: ({ row: t }) => (
        <Badge variant="outline" className="text-[11px]">
          {templateTriggerLabel(t)}
        </Badge>
      ),
    },
    {
      id: 'nodes',
      header: 'Nodes',
      skeletonClassName: 'w-20',
      cellRenderer: ({ row: t }) => (
        <Badge variant="outline" className="text-[11px]">
          {nodeCountLabel(t.nodeCount)}
        </Badge>
      ),
    },
    {
      id: 'updated',
      header: 'Updated',
      skeletonClassName: 'w-28',
      cellRenderer: ({ row: t }) => (
        <span className="text-[12px] text-muted-foreground">{fmtDate(t.updatedAt) || '—'}</span>
      ),
    },
    {
      id: 'actions',
      header: <span className="sr-only">Actions</span>,
      headerClassName: 'w-px',
      cellClassName: 'text-right',
      skeletonClassName: 'w-8',
      cellRenderer: ({ row: t }) => <DataTableActionsCell row={t} actions={getActions(t)} primaryIconOnly />,
    },
  ];
}
