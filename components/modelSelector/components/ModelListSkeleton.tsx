import { Skeleton } from '@/components/ui/skeleton';

/** How many skeleton rows mirror the model list while the catalog loads. */
const MODEL_LIST_SKELETON_ROWS = 4;

/** Loading placeholder (§2.8): rows mirroring `ModelListItem`'s layout —
 *  provider glyph, name line and description line per model. */
export const ModelListSkeleton = () => (
  <div className="flex flex-col gap-0.5" aria-hidden="true">
    {Array.from({ length: MODEL_LIST_SKELETON_ROWS }, (_, i) => (
      <div key={i} className="flex items-center gap-2 px-2 py-1.5">
        <Skeleton className="size-4 shrink-0 rounded-full" />
        <div className="flex flex-1 flex-col gap-1">
          <Skeleton className="h-3.5 w-32" />
          <Skeleton className="h-3 w-44" />
        </div>
      </div>
    ))}
  </div>
);
