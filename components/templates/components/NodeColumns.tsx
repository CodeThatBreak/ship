import type { ColumnDef } from "@tanstack/react-table";
import { Badge } from "@/components/ui/badge";
import { fmtDate } from "@/lib/format";
import { iconForIconName } from "@/components/templateEditor/icons";
import { isNodeKind, scopeOf } from "../constants";
import type { NodeRow } from "../types";

/**
 * The catalog's table columns (static — hoisted, no per-render identity).
 * BUILT-INS get no row actions at all; custom rows' actions come from
 * `getActions` (DataTable appends the actions column).
 */
export const nodeColumns: ColumnDef<NodeRow>[] = [
  {
    accessorKey: "name",
    header: "Node",
    cell: ({ row }) => {
      const n = row.original;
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
          {n.description && (
            <p className="mt-0.5 mb-0 truncate pl-8 text-[12px] text-muted-foreground">
              {n.description}
            </p>
          )}
        </div>
      );
    },
  },
  {
    // plain text, not a badge — the scope badge is the row's one visual
    // marker; the kind glyph already carries this for custom nodes
    accessorKey: "kind",
    header: "Kind",
    cell: ({ row }) => (
      <span className="text-[12px] text-muted-foreground">
        {isNodeKind(row.original.kind) ? row.original.kind : "—"}
      </span>
    ),
  },
  {
    id: "scope",
    accessorFn: (n) => scopeOf(n),
    header: "Scope",
    cell: ({ row }) => {
      const scope = scopeOf(row.original);
      return scope === "built-in" ? (
        <Badge className="bg-info/10 text-info">built-in</Badge>
      ) : (
        <Badge variant="outline">{scope}</Badge>
      );
    },
  },
  {
    // version + date in one quiet cell — a whole column of repeated "v1"
    // is noise; keep the updatedAt ordering the catalog sorts by
    accessorKey: "updatedAt",
    header: "Updated",
    cell: ({ row }) => {
      const n = row.original;
      const date = fmtDate(n.updatedAt);
      return (
        <span className="text-[12px] text-muted-foreground tabular-nums whitespace-nowrap">
          v{n.version}
          {date ? ` · ${date}` : ""}
        </span>
      );
    },
    // default view: built-ins pinned first, newest within each group
    sortingFn: (a, b) => {
      const rank = (n: NodeRow) => (n.isBuiltin ? 0 : 1);
      if (rank(a.original) !== rank(b.original))
        return rank(a.original) - rank(b.original);
      return b.original.updatedAt.localeCompare(a.original.updatedAt);
    },
  },
];
