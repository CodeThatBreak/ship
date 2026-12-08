import { Skeleton } from '@/components/ui/skeleton';

const COLUMN_WIDTHS = ['w-64', 'w-20', 'w-20', 'w-32', 'w-20', 'w-8'];
const SKELETON_ROWS = 8;

/**
 * Flows list loading state: mirrors the `TableScreen` chrome — header band,
 * toolbar row, then the table's header and skeleton rows.
 */
export default function FlowsLoading() {
  return (
    <div aria-busy="true" className="flex min-h-0 flex-1 flex-col">
      <header className="flex flex-col gap-3 border-b border-border px-4 py-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <Skeleton className="h-5 w-20" />
          <Skeleton className="mt-1 h-3 w-[280px]" />
        </div>
      </header>

      <div className="flex min-h-12 flex-wrap items-center justify-between gap-x-4 gap-y-1 border-b border-border px-4 py-2">
        <div className="flex items-center gap-1">
          <Skeleton className="h-7 w-16 rounded-md" />
          <Skeleton className="h-7 w-24 rounded-md" />
          <Skeleton className="h-7 w-24 rounded-md" />
        </div>
        <Skeleton className="h-7 w-8 rounded-md" />
      </div>

      <div className="min-h-0 flex-1 overflow-hidden">
        <div className="flex h-10 items-center gap-6 border-b border-border bg-muted px-4">
          {COLUMN_WIDTHS.map((width, index) => (
            <Skeleton key={index} className={`h-3 ${width}`} />
          ))}
        </div>
        {Array.from({ length: SKELETON_ROWS }, (_, rowIndex) => (
          <div key={rowIndex} className="flex h-12 items-center gap-6 border-b border-border px-4">
            {COLUMN_WIDTHS.map((width, columnIndex) => (
              <Skeleton key={columnIndex} className={`h-4 ${width}`} />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
