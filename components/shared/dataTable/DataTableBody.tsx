'use client';

import * as React from 'react';
import { flexRender, type Table as TanStackTable } from '@tanstack/react-table';
import { SearchX } from 'lucide-react';
import { TableBody, TableCell, TableRow } from '@/components/ui/table';
import { cn } from '@/lib/utils';
import { DataTableSkeletonRows } from './DataTableSkeletonRows';
import { DataTableTreeCell } from './DataTableTreeCell';

/** The table body: skeleton rows while loading, the rendered rows (with the
 *  tree cell on the first column for sub-row tables), or the empty state. */
export function DataTableBody<TData>({
  table,
  loading,
  getSubrows,
  onRowClick,
  rowClassName,
  emptyMessage,
  columnCount,
}: {
  table: TanStackTable<TData>;
  loading: boolean;
  getSubrows?: (row: TData) => TData[] | undefined;
  onRowClick?: (row: TData) => void;
  rowClassName?: (row: TData) => string | undefined;
  emptyMessage: React.ReactNode;
  columnCount: number;
}) {
  const rows = table.getRowModel().rows;

  return (
    <TableBody>
      {loading ? (
        <DataTableSkeletonRows table={table} />
      ) : rows.length ? (
        rows.map(row => (
          <TableRow
            key={row.id}
            onClick={onRowClick ? () => onRowClick(row.original) : undefined}
            className={cn(onRowClick && 'cursor-pointer', rowClassName?.(row.original))}
          >
            {row.getVisibleCells().map((cell, i) => {
              const content = flexRender(cell.column.columnDef.cell, cell.getContext());
              if (i === 0 && getSubrows) {
                return (
                  <TableCell key={cell.id}>
                    <DataTableTreeCell row={row} content={content} />
                  </TableCell>
                );
              }
              return <TableCell key={cell.id}>{content}</TableCell>;
            })}
          </TableRow>
        ))
      ) : (
        <TableRow>
          <TableCell colSpan={columnCount} className="h-28 text-center">
            <span className="inline-flex flex-col items-center gap-1.5 text-muted-foreground">
              <SearchX size={16} />
              <span className="text-[13px]">{emptyMessage}</span>
            </span>
          </TableCell>
        </TableRow>
      )}
    </TableBody>
  );
}
