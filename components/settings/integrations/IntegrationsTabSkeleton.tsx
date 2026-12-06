import { Skeleton } from '@/components/ui/skeleton';

/** Tab content skeleton while instance lists load. */
export const IntegrationsTabSkeleton = () => (
  <div aria-hidden className="flex-1">
    <div className="flex items-center justify-between gap-3 mb-2">
      <Skeleton className="h-9 w-[286px] rounded-lg" />
      <Skeleton className="h-8 w-[104px] rounded-lg" />
    </div>
    <div className="grid gap-2.5">
      <Skeleton className="h-[70px] w-full rounded-lg" />
      <Skeleton className="h-[70px] w-full rounded-lg" />
      <Skeleton className="h-[70px] w-2/3 rounded-lg" />
    </div>
  </div>
);
