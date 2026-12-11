import { ChevronDown, ChevronRight } from 'lucide-react';
import { TableCell, TableRow } from '@/components/ui/table';
import { cn } from '@/lib/utils';
import { TABLE_SCREEN_ACTION } from '../../constants/action';
import type { TableScreenAction } from '../../types/action';
import type { GroupedTableNode } from './utils/groupRows';

const DEPTH_INDENT_PX = 24;
const BASE_INDENT_PX = 16;

/** A collapsible group header spanning all `colSpan` columns. The chevron
 *  sits in a fixed slot and the label truncates (`min-w-0`) so long labels
 *  shrink instead of pushing the count out; toggling dispatches
 *  `GROUP_TOGGLED` for the group's path id. */
export function TableGroupRow<TData>({
  group,
  colSpan,
  onAction,
}: {
  group: Extract<GroupedTableNode<TData>, { kind: 'group' }>;
  colSpan: number;
  onAction?: (action: TableScreenAction<TData>) => void;
}) {
  const Icon = group.collapsed ? ChevronRight : ChevronDown;

  return (
    <TableRow className={cn('bg-muted/60 hover:bg-muted/60', group.depth > 0 && 'bg-muted/30 hover:bg-muted/30')}>
      <TableCell colSpan={colSpan} className="p-0">
        <button
          type="button"
          aria-expanded={!group.collapsed}
          className="flex w-full items-center gap-2 py-2 pr-4 text-left text-[13px] font-medium text-foreground"
          style={{ paddingLeft: BASE_INDENT_PX + group.depth * DEPTH_INDENT_PX }}
          onClick={
            onAction
              ? () =>
                  onAction({
                    type: TABLE_SCREEN_ACTION.GROUP_TOGGLED,
                    payload: { groupId: group.id, collapsed: !group.collapsed },
                  })
              : undefined
          }
        >
          <span className="flex w-4 shrink-0 justify-center">
            <Icon size={14} className="text-muted-foreground" />
          </span>
          <span className="min-w-0 truncate">{group.label}</span>
          <span className="shrink-0 text-xs font-normal text-muted-foreground tabular-nums">({group.count})</span>
        </button>
      </TableCell>
    </TableRow>
  );
}
