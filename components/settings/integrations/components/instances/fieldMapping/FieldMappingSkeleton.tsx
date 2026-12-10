'use client';
import { Skeleton } from '@/components/ui/skeleton';
import { TASK_FIELD_KINDS } from '@/components/settings/integrations/constants/fieldMapping';

/** Pending state of the mapping modal — mirrors the editor's layout
 *  (three rule sections + the preview panel), AGENTS.md §2.8. */
export const FieldMappingSkeleton = () => (
  <div aria-hidden className="grid gap-4">
    {TASK_FIELD_KINDS.map(kind => (
      <div key={kind} className="grid gap-1.5">
        <Skeleton className="h-3.5 w-24" />
        <Skeleton className="h-8 w-full" />
        <Skeleton className="h-8 w-full" />
      </div>
    ))}
    <Skeleton className="h-24 w-full" />
  </div>
);