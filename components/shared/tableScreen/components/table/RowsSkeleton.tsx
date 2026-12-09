import { Skeleton } from '@/components/ui/skeleton';
import { TableCell, TableRow } from '@/components/ui/table';
import { cn } from '@/lib/utils';
import type { TableScreenColumn } from '../../types';

/** Skeleton rows mirroring the table's column shape while the first page loads (§2.8). */
export function TableRowsSkeleton<TData>({
  columns,
  rows,
}: {
  columns: readonly TableScreenColumn<TData>[];
  rows: number;
}) {
  return (
    <>
      {Array.from({ length: rows }, (_, rowIndex) => (
        <TableRow key={rowIndex}>
          {columns.map(column => (
            <TableCell
              key={column.id}
              className={column.cellClassName}
              style={column.width !== undefined ? { width: column.width } : undefined}
            >
              <Skeleton className={cn('h-4', column.skeletonClassName ?? 'w-24')} />
            </TableCell>
          ))}
        </TableRow>
      ))}
    </>
  );
}
