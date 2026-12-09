import { TableCell, TableRow } from '@/components/ui/table';
import { cn } from '@/lib/utils';
import type { TableScreenColumn } from '../../types';

/** One body row: renders every column's cell and owns its click handler, so
 *  the table never creates event callbacks inside its `.map()` (§2.5). */
export function TableBodyRow<TData>({
  row,
  rowIndex,
  columns,
  rowClassName,
  onRowClick,
}: {
  row: TData;
  rowIndex: number;
  columns: readonly TableScreenColumn<TData>[];
  rowClassName?: string;
  onRowClick?: (row: TData) => void;
}) {
  return (
    <TableRow
      onClick={onRowClick ? () => onRowClick(row) : undefined}
      className={cn(onRowClick && 'cursor-pointer', rowClassName)}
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
