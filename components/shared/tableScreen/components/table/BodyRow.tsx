import { TableCell, TableRow } from '@/components/ui/table';
import { cn } from '@/lib/utils';
import { TABLE_SCREEN_ACTION } from '../../constants/action';
import type { TableScreenAction } from '../../types/action';
import type { TableScreenColumn } from '../../types';

/** One body row: renders every column's cell and, when `rowClickable`, owns
 *  its click handler dispatching `ROW_CLICKED` — so the table never creates
 *  event callbacks inside its `.map()` (§2.5). */
export function TableBodyRow<TData>({
  row,
  rowIndex,
  columns,
  rowClassName,
  rowClickable = false,
  onAction,
}: {
  row: TData;
  rowIndex: number;
  columns: readonly TableScreenColumn<TData>[];
  rowClassName?: string;
  /** Enables the row click (cursor + `ROW_CLICKED` dispatch). */
  rowClickable?: boolean;
  onAction?: (action: TableScreenAction<TData>) => void;
}) {
  const clickable = rowClickable && onAction !== undefined;

  return (
    <TableRow
      onClick={
        clickable ? () => onAction({ type: TABLE_SCREEN_ACTION.ROW_CLICKED, payload: { row } }) : undefined
      }
      className={cn(clickable && 'cursor-pointer', rowClassName)}
    >
      {columns.map(column => (
        <TableCell
          key={column.id}
          className={cn('px-4', column.cellClassName)}
          style={column.width !== undefined ? { width: column.width } : undefined}
        >
          {column.cellRenderer({ row, rowIndex })}
        </TableCell>
      ))}
    </TableRow>
  );
}
