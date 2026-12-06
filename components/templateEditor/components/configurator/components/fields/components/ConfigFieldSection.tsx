"use client";
/** One collapsible group of related node settings. */
import type { ReactNode } from "react";
import { ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";

export function ConfigFieldSection({
  title,
  defaultOpen = false,
  bleed = false,
  hint,
  children,
}: {
  title: string;
  defaultOpen?: boolean;
  /** Extend the header surface to the drawer edges while keeping fields aligned. */
  bleed?: boolean;
  /** Muted right-aligned summary in the collapsed header; hidden while open. */
  hint?: ReactNode;
  children: ReactNode;
}) {
  return (
    <details
      open={defaultOpen}
      className={cn(
        "group/section min-w-0 border-b border-border last:border-b-0",
        bleed && "-mx-5",
      )}
    >
      <summary
        className={cn(
          "flex min-h-9 w-full cursor-pointer list-none items-center gap-2 py-2 text-[13px] font-semibold outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/50 [&::-webkit-details-marker]:hidden",
          bleed && "bg-muted/40 px-5 hover:bg-muted/60",
        )}
      >
        <ChevronRight className="size-3.5 shrink-0 text-muted-foreground transition-transform group-open/section:rotate-90" />
        {title}
        {hint && (
          <span className="ml-auto min-w-0 max-w-[55%] truncate pl-3 text-[11.5px] font-normal text-muted-foreground group-open/section:hidden">
            {hint}
          </span>
        )}
      </summary>
      <div className={cn("grid gap-5 pt-4 pb-5", bleed && "px-5")}>{children}</div>
    </details>
  );
}
