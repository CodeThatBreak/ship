import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';

/** Skeleton mirroring <InstanceCard /> — icon square + two text lines — so the
 *  pending instance list resolves without layout shift (AGENTS.md §1.8). */
export function InstanceCardSkeleton() {
  return (
    <Card aria-hidden className="flex-row items-center gap-3 px-4 py-3">
      <Skeleton className="size-9 shrink-0 rounded-lg" />
      <div className="flex-1 min-w-0 grid gap-1.5">
        <Skeleton className="h-3.5 w-40" />
        <Skeleton className="h-3 w-56" />
      </div>
    </Card>
  );
}
