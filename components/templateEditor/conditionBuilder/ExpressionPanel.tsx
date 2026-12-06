"use client";
/**
 * The builder's read-back (the mock's "Expression" block): the label with the
 * Edit-raw escape, the compiled JSONata on an inset surface, then the live
 * result — a loading pulse, an error with retry, or the value coloured by
 * truthiness with the context it evaluated against.
 */
import { cn } from "@/lib/utils";
import { Button } from "../../ui/button";
import { PreviewLineSkeleton } from "./PreviewLineSkeleton";
import type { PreviewState } from "./types";

/** The result as display text (strings quoted, objects JSON). */
const renderValue = (v: unknown): string => {
  if (v === null) return "null";
  if (typeof v === "string" || typeof v === "object") return JSON.stringify(v);
  return String(v);
};

export function ExpressionPanel({
  expression,
  state,
  retry,
  lint,
  onEditRaw,
}: {
  /** the compiled JSONata (null/"" = nothing to show) */
  expression: string | null;
  state: PreviewState;
  /** offered on evaluation errors — re-runs the query */
  retry?: () => void;
  /** the client-side lint error, shown in place of the result */
  lint?: string | null;
  onEditRaw: () => void;
}) {
  if (!expression?.trim()) return null;
  return (
    <div className="grid gap-1">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11.5px] text-muted-foreground">Expression</span>
        <Button
          variant="link"
          size="xs"
          className="h-auto px-0 text-info"
          onClick={onEditRaw}
        >
          Edit raw
        </Button>
      </div>
      <div className="grid gap-1.5 rounded-lg bg-background/60 px-2.5 py-2">
        <code className="block font-mono text-[11.5px] break-words whitespace-pre-wrap text-foreground/90">
          {expression}
        </code>
        {lint ? (
          <p className="text-[11px] text-destructive m-0">{lint}</p>
        ) : state.loading ? (
          <PreviewLineSkeleton prefix="Result:" />
        ) : state.error ? (
          <p className="text-[11px] text-destructive m-0 flex items-center gap-1.5">
            <span>{state.error}</span>
            {retry && (
              <Button
                variant="link"
                size="xs"
                className="h-auto px-0 text-destructive"
                onClick={retry}
              >
                retry
              </Button>
            )}
          </p>
        ) : "value" in state ? (
          <p className="text-[11px] text-muted-foreground m-0">
            Result on{" "}
            {state.source === "run" ? "the last run" : "sample data"}:{" "}
            <span
              className={cn(
                typeof state.value === "boolean" &&
                  (state.value ? "text-success" : "text-destructive"),
              )}
            >
              {renderValue(state.value)}
            </span>
          </p>
        ) : null}
      </div>
    </div>
  );
}
