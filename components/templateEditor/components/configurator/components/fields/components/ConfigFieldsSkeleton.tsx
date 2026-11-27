"use client";
/** Loading shape for grouped node settings. */
import { Skeleton } from '../../../../../../ui/skeleton';
import { cn } from "@/lib/utils";

export function ConfigFieldsSkeleton({ bleed = false }: { bleed?: boolean }) {
  return (
    <div className={cn("grid", bleed && "-mx-5")} aria-hidden>
      {Array.from({ length: 2 }, (_, sectionIndex) => (
        <div
          key={sectionIndex}
          className="grid gap-4 border-b border-border last:border-b-0"
        >
          <div className={cn("flex min-h-9 items-center py-2", bleed && "bg-muted/40 px-5")}>
            <Skeleton className="h-4 w-28" />
          </div>
          {sectionIndex === 0 && (
            <div className={cn("grid gap-4 pt-4 pb-2", bleed && "px-5")}>
              {Array.from({ length: 2 }, (_, fieldIndex) => (
                <div key={fieldIndex} className="grid gap-2">
                  <Skeleton className="h-3.5 w-24" />
                  <Skeleton className="h-9 w-full rounded-lg" />
                </div>
              ))}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
