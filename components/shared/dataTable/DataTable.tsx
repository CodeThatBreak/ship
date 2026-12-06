'use client';

import * as React from 'react';
import {
  flexRender,
  getCoreRowModel,
  getExpandedRowModel,
  getFilteredRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  useReactTable,
  type ColumnDef,
  type ExpandedState,
  type SortingState,
} from '@tanstack/react-table';
import { ChevronDown, ChevronsUpDown, ChevronUp } from 'lucide-react';
import { Table, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { cn } from '@/lib/utils';
import { ACTIONS_COLUMN_ID, GRID_BORDERS_CLASS } from './constants';
import { DataTableActionsCell } from './DataTableActionsCell';
import { DataTableBody } from './DataTableBody';
import { DataTablePagination } from './DataTablePagination';
import { DataTableToolbar } from './DataTableToolbar';
import type { DataTableAction } from './types';

export type { DataTableAction } from './types';

/**
 * Reusable data table on top of the shadcn table primitives.
 */
export const DataTable = <TData, TValue>({
  columns,
  data,
  searchable = false,
  searchPlaceholder = 'Search…',
  toolbar,
  emptyMessage = 'No results.',
  loading = false,
  pageSize,
  initialSorting = [],
  onRowClick,
  rowClassName,
  className,
  getSubrows,
  getActions,
}: {
  columns: ColumnDef<TData, TValue>[];
  data: TData[];
  searchable?: boolean;
  searchPlaceholder?: string;
  toolbar?: React.ReactNode;
  emptyMessage?: React.ReactNode;
  loading?: boolean;
  pageSize?: number;
  initialSorting?: SortingState;
  onRowClick?: (row: TData) => void;
  rowClassName?: (row: TData) => string | undefined;
  className?: string;
  getSubrows?: (row: TData) => TData[] | undefined;
  getActions?: (row: TData) => DataTableAction<TData>[];
}) => {
  const [sorting, setSorting] = React.useState<SortingState>(initialSorting);
  const [globalFilter, setGlobalFilter] = React.useState('');
  const [expanded, setExpanded] = React.useState<ExpandedState>(true);

  const actionsColumn = React.useMemo<ColumnDef<TData, TValue>>(
    () => ({
      id: ACTIONS_COLUMN_ID,
      header: () => <span className="sr-only">Actions</span>,
      enableSorting: false,
      enableHiding: false,
      cell: ({ row }) => <DataTableActionsCell row={row.original} actions={getActions?.(row.original) ?? []} />,
    }),
    [getActions]
  );
  const allColumns = React.useMemo(
    () => (getActions ? [...columns, actionsColumn] : columns),
    [columns, actionsColumn, getActions]
  );

  const table = useReactTable({
    data,
    columns: allColumns,
    state: { sorting, globalFilter, ...(getSubrows ? { expanded } : {}) },
    onSortingChange: setSorting,
    onGlobalFilterChange: setGlobalFilter,
    onExpandedChange: getSubrows ? setExpanded : undefined,
    getSubRows: getSubrows,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    ...(getSubrows ? { getExpandedRowModel: getExpandedRowModel() } : {}),
    ...(searchable ? { getFilteredRowModel: getFilteredRowModel() } : {}),
    ...(pageSize ? { getPaginationRowModel: getPaginationRowModel() } : {}),
    initialState: pageSize ? { pagination: { pageSize } } : undefined,
    globalFilterFn: 'includesString',
    enableSortingRemoval: true,
    ...(getSubrows ? { paginateExpandedRows: false } : {}),
  });

  return (
    <div className={cn('flex flex-col gap-2', className)}>
      {(searchable || toolbar) && (
        <DataTableToolbar
          toolbar={toolbar}
          searchable={searchable}
          searchPlaceholder={searchPlaceholder}
          globalFilter={globalFilter}
          onGlobalFilterChange={setGlobalFilter}
        />
      )}

      <div className="rounded-lg border border-border bg-card overflow-x-auto">
        <Table className={GRID_BORDERS_CLASS}>
          <TableHeader>
            {table.getHeaderGroups().map(headerGroup => (
              <TableRow key={headerGroup.id} className="bg-muted/40 hover:bg-muted/40">
                {headerGroup.headers.map(header => {
                  const canSort = header.column.getCanSort();
                  const dir = header.column.getIsSorted();
                  const label = header.isPlaceholder
                    ? null
                    : flexRender(header.column.columnDef.header, header.getContext());
                  const sortIcon = canSort ? (
                    <span className="inline-flex items-center text-muted-foreground/70">
                      {dir === 'asc' ? (
                        <ChevronUp size={11} />
                      ) : dir === 'desc' ? (
                        <ChevronDown size={11} />
                      ) : (
                        <ChevronsUpDown size={11} className="opacity-40" />
                      )}
                    </span>
                  ) : null;

                  return (
                    <TableHead
                      key={header.id}
                      className={cn(canSort && 'p-0')}
                      aria-sort={
                        canSort ? (dir === 'asc' ? 'ascending' : dir === 'desc' ? 'descending' : 'none') : undefined
                      }
                    >
                      {canSort ? (
                        <button
                          type="button"
                          className="flex h-10 w-full items-center gap-1 px-4 text-left cursor-pointer select-none hover:text-foreground"
                          onClick={header.column.getToggleSortingHandler()}
                        >
                          {label}
                          {sortIcon}
                        </button>
                      ) : (
                        <span className="inline-flex items-center gap-1">{label}</span>
                      )}
                    </TableHead>
                  );
                })}
              </TableRow>
            ))}
          </TableHeader>
          <DataTableBody
            table={table}
            loading={loading}
            getSubrows={getSubrows}
            onRowClick={onRowClick}
            rowClassName={rowClassName}
            emptyMessage={emptyMessage}
            columnCount={allColumns.length}
          />
        </Table>
      </div>

      {pageSize ? <DataTablePagination table={table} /> : null}
    </div>
  );
};
