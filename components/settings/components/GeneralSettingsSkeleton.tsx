import { Skeleton } from '@/components/ui/skeleton';

/** One section-card placeholder — mirrors an `OverlayFormSection` (title,
 *  description, then the field stack it was given). */
const SectionSkeleton = ({ children }: { children: React.ReactNode }) => (
  <div className="rounded-xl border border-border bg-card p-5 sm:p-6">
    <Skeleton className="h-4 w-36 rounded-lg" />
    <Skeleton className="mt-1.5 h-3.5 w-64 rounded-lg" />
    <div className="mt-5 grid gap-5">{children}</div>
  </div>
);

/**
 * General settings body skeleton — shared by loading.tsx and the client
 * island. Mirrors the page-adapted overlay layout: section rail beside the
 * Status / Agent execution / Custom nodes cards.
 */
export const GeneralSettingsSkeleton = () => (
  <div aria-hidden className="grid gap-5 md:grid-cols-[200px_minmax(0,1fr)] md:gap-10">
    <div className="grid content-start gap-1">
      <Skeleton className="h-9 rounded-lg" />
      <Skeleton className="h-9 rounded-lg" />
      <Skeleton className="h-9 rounded-lg" />
    </div>
    <div className="grid min-w-0 content-start gap-5">
      <SectionSkeleton>
        <div className="flex flex-wrap gap-2.5">
          <Skeleton className="h-6 w-36 rounded-full" />
          <Skeleton className="h-6 w-32 rounded-full" />
          <Skeleton className="h-6 w-24 rounded-full" />
          <Skeleton className="h-6 w-20 rounded-full" />
        </div>
      </SectionSkeleton>

      <SectionSkeleton>
        <div className="grid gap-2.5">
          <Skeleton className="h-3.5 w-64" />
          <Skeleton className="h-8 w-[280px] rounded-lg" />
          <Skeleton className="h-7 w-[270px] rounded-lg" />
          <Skeleton className="h-3 w-3/4" />
        </div>
        <div className="grid gap-2.5">
          <Skeleton className="h-3.5 w-28" />
          <Skeleton className="h-8 max-w-[280px] w-full rounded-lg" />
          <Skeleton className="h-3 w-2/3" />
        </div>
      </SectionSkeleton>

      <SectionSkeleton>
        <div className="grid gap-2.5">
          <div className="flex items-center justify-between gap-3">
            <Skeleton className="h-3.5 w-16" />
            <Skeleton className="h-7 w-[112px] rounded-lg" />
          </div>
          <Skeleton className="h-[62px] w-full rounded-lg" />
          <Skeleton className="h-[62px] w-full rounded-lg" />
          <Skeleton className="h-3 w-2/3" />
        </div>
        <div className="grid gap-2.5">
          <Skeleton className="h-3.5 w-28" />
          <Skeleton className="h-16 w-full rounded-lg" />
          <Skeleton className="h-3 w-3/4" />
        </div>
      </SectionSkeleton>
    </div>
  </div>
);
