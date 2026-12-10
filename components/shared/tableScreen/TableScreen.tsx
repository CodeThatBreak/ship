'use client';

import { useEffect, useMemo, useRef, type ReactNode } from 'react';
import { TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { cn } from '@/lib/utils';
import { toast } from '@/components/ui/toast';
import { TABLE_SCREEN_ACTION } from './constants/action';
import { TableScreenLayout } from './TableScreenLayout';
import { Toolbar } from './components/toolbar/Toolbar';
import { TableBodyRow } from './components/table/BodyRow';
import { TableEmptyRow } from './components/table/EmptyRow';
import { TableGroupRow } from './components/table/GroupRow';
import { TableRowsSkeleton } from './components/table/RowsSkeleton';
import { buildGroupedNodes } from './components/table/utils/groupRows';
import type { TableScreenAction } from './types/action';
import type {
  TableScreenColumn,
  TableScreenError,
  TableScreenGrouping,
  TableScreenSearch,
  TableScreenToolbarConfig,
} from './types';
import type { TableScreenHeaderAction } from './components/header/types/header';

/** Grid borders on every cell, matching the table screen design. */
const TABLE_CLASS =
  'w-full text-sm [&_td:not(:last-child)]:border-r [&_td]:border-border [&_th:not(:last-child)]:border-r [&_th]:border-border';
const DEFAULT_SKELETON_ROWS = 10;
const ERROR_TOAST_TIMEOUT_MS = 8000;

export type TableScreenProps<TData> = {
  title: string;
  description?: ReactNode;
  /** Extra actions at the right of the header band. */
  actions?: readonly TableScreenHeaderAction[];
  /** Controlled search input; omit to hide it. */
  search?: TableScreenSearch;
  /** View switcher, filters, toolbar actions and refresh; omit to hide the toolbar. */
  toolbar?: TableScreenToolbarConfig;
  columns: readonly TableScreenColumn<TData>[];
  /** The rows to render — already filtered by the caller's view/filters. */
  rows: readonly TData[];
  /** Stable row identity for React keys. */
  getRowId: (row: TData) => string;
  /** Grouping config: the groupable fields, the active nesting levels
   *  (outer-to-inner; omit or `selectedIds: []` for a flat table) and the
   *  collapsed groups. Shows the toolbar settings menu (gear) with its nested group-by submenu; level changes
   *  dispatch `GROUP_BY_CHANGED` and header toggles `GROUP_TOGGLED`. */
  grouping?: TableScreenGrouping<TData>;
  /** Initial load only: renders skeleton rows. Background refetches keep the rows. */
  loading?: boolean;
  /** A failed load, surfaced as a toast with a retry when `error.retryable`. */
  error?: TableScreenError;
  /** Shown when `rows` is empty. */
  emptyMessage?: ReactNode;
  /** Rendered instead of the table when `rows` is empty (a richer no-data
   *  screen). Falls back to an empty row inside the table when omitted. */
  emptyState?: ReactNode;
  skeletonRows?: number;
  rowClassName?: (row: TData) => string | undefined;
  /** Enables row clicks: pointer cursor and a `ROW_CLICKED` dispatch per row. */
  rowClickable?: boolean;
  /** Enables the scroll sentinel, which dispatches `REACHED_END` when the
   *  scroll area's bottom enters the viewport. */
  reachEndEnabled?: boolean;
  reachEndDisabled?: boolean;
  /** Rendered under the table inside the scroll area (append spinner, end marker). */
  footer?: ReactNode;
  /**
   * The single dispatch for every user intent — search typing, view changes,
   * filter toggles, header/toolbar actions, refresh, retry, row clicks and
   * scroll pagination. Switch on `action.type` (`TABLE_SCREEN_ACTION`) and
   * translate to the screen's own actions; configs above carry no callbacks.
   */
  onAction: (action: TableScreenAction<TData>) => void;
};

/**
 * Generic full-bleed table screen: header band (title, description, search,
 * actions), the toolbar row, then a bordered table in the layout's own scroll
 * area with scroll pagination. Column rendering and every state are driven by
 * props, so one component serves any row type; every interaction leaves
 * through the one `onAction` dispatch.
 *
 * The raw `<table>` (not the ui `Table` root) keeps the layout's scroll area as
 * the only scroll container, so the sticky header tracks it.
 */
export function TableScreen<TData>({
  title,
  description,
  actions,
  search,
  toolbar,
  columns,
  rows,
  getRowId,
  grouping,
  loading = false,
  error,
  emptyMessage = 'No results.',
  emptyState,
  skeletonRows = DEFAULT_SKELETON_ROWS,
  rowClassName,
  rowClickable = false,
  reachEndEnabled = false,
  reachEndDisabled,
  footer,
  onAction,
}: TableScreenProps<TData>) {
  const lastErrorSignature = useRef<string | null>(null);

  // A failed load surfaces as a toast (with retry); the signature guard keeps a
  // re-render with the same error from re-toasting it.
  useEffect(() => {
    if (!error) {
      lastErrorSignature.current = null;
      return;
    }
    const signature = `${String(error.title ?? '')}|${String(error.message)}|${error.retryable ? 'retryable' : ''}`;
    if (lastErrorSignature.current === signature) return;
    lastErrorSignature.current = signature;
    toast.add({
      type: 'error',
      title: error.title ?? 'Something went wrong',
      description: error.message,
      timeout: ERROR_TOAST_TIMEOUT_MS,
      actionProps: error.retryable
        ? {
            children: 'Retry',
            onClick: () => onAction({ type: TABLE_SCREEN_ACTION.RETRY, payload: {} }),
          }
        : undefined,
    });
  }, [error, onAction]);

  // Resolve the selected levels against the known options (unknown or
  // duplicate ids drop out) and flatten once per rows/selection change.
  const groupedNodes = useMemo(() => {
    if (!grouping || grouping.selectedIds.length === 0) return null;
    const byId = new Map(grouping.options.map(option => [option.id, option]));
    const selectedOptions = [...new Set(grouping.selectedIds)]
      .map(id => byId.get(id))
      .filter(option => option !== undefined);
    if (selectedOptions.length === 0) return null;
    const collapsed = new Set<string>(grouping.collapsedIds ?? []);
    return buildGroupedNodes(rows, selectedOptions, collapsed, grouping.showEmptyGroups ?? false);
  }, [grouping, rows]);

  const groupByPicker = useMemo(
    () =>
      grouping
        ? {
            options: grouping.options.map(option => ({ id: option.id, label: option.label })),
            selectedIds: grouping.selectedIds,
            showEmptyGroups: grouping.showEmptyGroups ?? false,
          }
        : undefined,
    [grouping]
  );

  const showToolbar = toolbar !== undefined || groupByPicker !== undefined;

  return (
    <TableScreenLayout
      title={title}
      description={description}
      actions={actions}
      searchValue={search?.value}
      searchPlaceholder={search?.placeholder}
      toolbar={
        showToolbar ? (
          <Toolbar
            viewSwitcher={toolbar?.viewSwitcher}
            meta={toolbar?.meta}
            filterGroups={toolbar?.filterGroups}
            showClearFilters={toolbar?.showClearFilters}
            actions={toolbar?.actions}
            showRefresh={toolbar?.showRefresh}
            refreshing={toolbar?.refreshing}
            groupBy={groupByPicker}
            onAction={onAction}
          />
        ) : undefined
      }
      onAction={onAction}
      reachEndEnabled={reachEndEnabled}
      reachEndDisabled={reachEndDisabled}
      footer={footer}
    >
      {!loading && !error && rows.length === 0 && emptyState ? (
        emptyState
      ) : (
        <table className={TABLE_CLASS}>
          <TableHeader className="sticky top-0 z-10 bg-muted">
            <TableRow className="hover:bg-transparent">
              {columns.map(column => (
                <TableHead
                  key={column.id}
                  className={cn('px-4', column.headerClassName)}
                  style={column.width !== undefined ? { width: column.width } : undefined}
                >
                  {column.header}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <tbody>
            {loading ? (
              <TableRowsSkeleton columns={columns} rows={skeletonRows} />
            ) : rows.length === 0 ? (
              <TableEmptyRow colSpan={columns.length} message={emptyMessage} />
            ) : groupedNodes ? (
              groupedNodes.map(node =>
                node.kind === 'group' ? (
                  <TableGroupRow key={node.id} group={node} colSpan={columns.length} onAction={onAction} />
                ) : (
                  <TableBodyRow
                    key={getRowId(node.row)}
                    row={node.row}
                    rowIndex={node.rowIndex}
                    columns={columns}
                    rowClassName={rowClassName?.(node.row)}
                    rowClickable={rowClickable}
                    onAction={onAction}
                  />
                )
              )
            ) : (
              rows.map((row, rowIndex) => (
                <TableBodyRow
                  key={getRowId(row)}
                  row={row}
                  rowIndex={rowIndex}
                  columns={columns}
                  rowClassName={rowClassName?.(row)}
                  rowClickable={rowClickable}
                  onAction={onAction}
                />
              ))
            )}
          </tbody>
        </table>
      )}
    </TableScreenLayout>
  );
}
