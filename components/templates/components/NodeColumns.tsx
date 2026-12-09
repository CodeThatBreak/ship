import { Badge } from '@/components/ui/badge';
import { DataTableActionsCell } from '@/components/shared/dataTable/DataTableActionsCell';
import type { DataTableAction } from '@/components/shared/dataTable/types';
import type { TableScreenColumn } from '@/components/shared/tableScreen/types';
import { fmtDate } from '@/lib/format';
import { iconForIconName } from '@/components/templateEditor/icons';
import { isNodeKind, scopeOf } from '../constants';
import type { NodeRow } from '../types';

/**
 * The catalog's table columns. BUILT-INS get no row actions at all; custom
 * rows' actions come from `getActions` through the shared actions cell.
 */
export function buildNodeColumns(
  getActions: (node: NodeRow) => DataTableAction<NodeRow>[]
): TableScreenColumn<NodeRow>[] {
  return [
    {
      id: 'name',
      header: 'Node',
      skeletonClassName: 'w-64',
      cellRenderer: ({ row: n }) => {
        // the row's own lucide icon name (what the builder palette renders),
        // falling back through the kind — never a generic glyph
        const Icon = iconForIconName(n.icon, n.kind, n.key);
        return (
          <div className="min-w-[220px] max-w-[480px]">
            <div className="flex min-w-0 items-center gap-2">
              <span className="inline-grid size-6 shrink-0 place-items-center rounded-lg bg-muted text-muted-foreground">
                <Icon size={12} />
              </span>
              <span className="truncate text-[13px] font-medium">{n.name}</span>
            </div>
          </div>
        );
      },
    },
    {
      id: 'description',
      header: 'Description',
      skeletonClassName: 'w-64',
      cellRenderer: ({ row: n }) => (
        <p className="m-0 max-w-[420px] truncate text-[12px] text-muted-foreground">{n.description || '—'}</p>
      ),
    },
    {
      // plain text, not a badge — the scope badge is the row's one visual
      // marker; the kind glyph already carries this for custom nodes
      id: 'kind',
      header: 'Kind',
      skeletonClassName: 'w-20',
      cellRenderer: ({ row: n }) => (
        <span className="text-[12px] text-muted-foreground">{isNodeKind(n.kind) ? n.kind : '—'}</span>
      ),
    },
    {
      id: 'scope',
      header: 'Scope',
      skeletonClassName: 'w-20',
      cellRenderer: ({ row: n }) => {
        const scope = scopeOf(n);
        return scope === 'built-in' ? (
          <Badge className="bg-info/10 text-info">built-in</Badge>
        ) : (
          <Badge variant="outline">{scope}</Badge>
        );
      },
    },
    {
      // version + date in one quiet cell — a whole column of repeated "v1"
      // is noise; keep the updatedAt ordering the catalog sorts by
      id: 'updated',
      header: 'Updated',
      skeletonClassName: 'w-28',
      cellRenderer: ({ row: n }) => {
        const date = fmtDate(n.updatedAt);
        return (
          <span className="text-[12px] text-muted-foreground tabular-nums whitespace-nowrap">
            v{n.version}
            {date ? ` · ${date}` : ''}
          </span>
        );
      },
    },
    {
      id: 'actions',
      header: <span className="sr-only">Actions</span>,
      headerClassName: 'w-px',
      cellClassName: 'text-right',
      skeletonClassName: 'w-8',
      cellRenderer: ({ row: n }) => <DataTableActionsCell row={n} actions={getActions(n)} primaryIconOnly />,
    },
  ];
}
