import { Skeleton } from '@/components/ui/skeleton';

/** Skeleton mirroring <LocalAgentOptions /> — title/subtitle, toggle chips row
 *  + timeout text — so the settings query resolves without layout shift
 *  (AGENTS.md §1.8). Shown while GET /api/settings has no localAgent yet. */
export function LocalAgentOptionsSkeleton() {
  return (
    <div aria-hidden className="grid gap-2.5">
      <div className="grid gap-1.5">
        <Skeleton className="h-3.5 w-32" />
        <Skeleton className="h-3 w-48" />
      </div>
      <div className="flex flex-wrap gap-2 items-center">
        <Skeleton className="h-8 w-44 rounded-md" />
        <Skeleton className="h-8 w-24 rounded-md" />
        <Skeleton className="h-3 w-20" />
      </div>
    </div>
  );
}
