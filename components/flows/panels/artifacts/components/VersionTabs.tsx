"use client";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { FLOW_STATUS } from "@/constants/flow";
import { defaultVersionLabel } from "../utils/versionLabel";

/** Version selector styled as a compact button group, not an ARIA tablist. */
export const VersionTabs = ({
  arts,
  sel,
  onSel,
  className,
  captions,
  versionLabel = defaultVersionLabel,
}: {
  arts: { id: string; version: number; status: string }[];
  sel?: string;
  onSel: (id: string) => void;
  className?: string;
  captions?: Map<string, string>;
  /** Overrides the default `v1` label — the agent panel calls its versions runs. */
  versionLabel?: (version: number) => string;
}) => (
  <div role="group" aria-label="Artifact versions" className={cn("flex gap-1.5 flex-wrap", className)}>
    {arts.map((a) => {
      const caption = captions?.get(a.id);
      return (
        <Button
          key={a.id}
          size="sm"
          variant={sel === a.id ? "default" : "outline"}
          aria-pressed={sel === a.id}
          className={cn(
            "whitespace-nowrap",
            caption && "h-auto flex-col items-center gap-0 px-2.5 py-1",
          )}
          onClick={() => onSel(a.id)}
        >
          <span>
            {versionLabel(a.version)}
            {a.status === FLOW_STATUS.APPROVED ? " ✓" : ""}
          </span>
          {caption && (
            <span
              className={cn(
                "text-[10px] leading-tight max-w-40 truncate",
                sel === a.id ? "text-primary-foreground/70" : "text-muted-foreground",
              )}
            >
              {caption}
            </span>
          )}
        </Button>
      );
    })}
  </div>
);
