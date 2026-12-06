"use client";
/**
 * The joiner between two condition rows: a small `AND` / `OR` word. The
 * grammar joins every row with one combinator, so clicking the word toggles
 * that single value — every joiner in the group updates together.
 */
import { Button } from "../../ui/button";
import { COMBINATOR_LABELS } from "./constants";
import type { Combinator } from "./types";

export function CombinatorToggle({
  combinator,
  onToggle,
}: {
  combinator: Combinator;
  onToggle: () => void;
}) {
  const other = combinator === "and" ? "or" : "and";
  return (
    <Button
      variant="ghost"
      size="xs"
      title={`Match ${COMBINATOR_LABELS[other]} instead`}
      aria-label={`Rows match ${COMBINATOR_LABELS[combinator]}. Switch to ${COMBINATOR_LABELS[other]}.`}
      className="h-auto w-fit px-1 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground hover:text-foreground"
      onClick={onToggle}
    >
      {combinator}
    </Button>
  );
}
