import { Skeleton } from '@/components/ui/skeleton';
import { TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { cn } from '@/lib/utils';

type SkeletonColumn = {
  id: string;
  cellWidth: string;
  headerWidth?: string;
  headerClassName?: string;
  cellClassName?: string;
};

/** Mirrors `buildTaskColumns`: ID, Summary, Type, Status, Priority, actions. */
const COLUMNS: readonly SkeletonColumn[] = [
  { id: 'id', cellWidth: 'w-20', headerWidth: 'w-10' },
  { id: 'summary', cellWidth: 'w-64', headerWidth: 'w-16' },
  { id: 'type', cellWidth: 'w-20', headerWidth: 'w-8' },
  { id: 'status', cellWidth: 'w-20', headerWidth: 'w-10' },
  { id: 'priority', cellWidth: 'w-20', headerWidth: 'w-12' },
  { id: 'actions', cellWidth: 'w-8', headerClassName: 'w-px', cellClassName: 'text-right' },
];

const SKELETON_ROWS = 8;

/** Same grid borders as `TableScreen`'s table. */
const TABLE_CLASS =
  'w-full text-sm [&_td:not(:last-child)]:border-r [&_td]:border-border [&_th:not(:last-child)]:border-r [&_th]:border-border';

/**
 * Workspace default loading state (the Tasks page): mirrors the shared
 * `TableScreen` chrome for the full-bleed index route — header band with the
 * search field, toolbar row with filter/refresh, then the table's sticky
 * header and skeleton rows with the real column shapes.
 */
export default function WorkspaceLoading() {
  return (
    <div aria-busy="true" className="flex min-h-0 flex-1 flex-col">
      <header className="flex flex-col items-stretch gap-3 border-b border-border px-4 py-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <Skeleton className="h-4 w-12" />
          <Skeleton className="mt-1 h-3 w-[320px]" />
        </div>
        <div className="flex w-full shrink-0 items-center justify-end gap-2 sm:w-auto">
          <Skeleton className="h-8 w-full rounded-md sm:w-56" />
        </div>
      </header>

      <div className="flex min-h-12 flex-wrap items-center justify-between gap-x-4 gap-y-1 border-b border-border px-4 py-2">
        <div />
        <div className="flex items-center gap-1">
          <Skeleton className="size-7 rounded-md" />
          <Skeleton className="size-7 rounded-md" />
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-hidden">
        <table className={TABLE_CLASS}>
          <TableHeader className="sticky top-0 z-10 bg-muted/40">
            <TableRow className="hover:bg-transparent">
              {COLUMNS.map(column => (
                <TableHead key={column.id} className={cn('px-4', column.headerClassName)}>
                  {column.headerWidth && <Skeleton className={cn('h-3', column.headerWidth)} />}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {Array.from({ length: SKELETON_ROWS }, (_, rowIndex) => (
              <TableRow key={rowIndex}>
                {COLUMNS.map(column => (
                  <TableCell key={column.id} className={cn('px-4', column.cellClassName)}>
                    <Skeleton className={cn('h-4', column.cellWidth)} />
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </table>
      </div>
    </div>
  );
}
