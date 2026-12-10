'use client';
import { Skeleton } from '@/components/ui/skeleton';

/** Pending state of the mapping modal — mirrors the editor's layout
 *  (hint text, field-kind tabs, rule rows + add control), AGENTS.md §2.8. */
export const FieldMappingSkeleton = () => (
  <div aria-hidden className="grid gap-4">
    <Skeleton className="h-4 w-2/3" />
    <Skeleton className="h-9 w-72" />
    <div className="grid gap-2">
      <Skeleton className="h-9 w-full" />
      <Skeleton className="h-9 w-full" />
      <Skeleton className="h-10 w-full" />
    </div>
  </div>
);
