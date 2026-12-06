"use client";
/**
 * The field editor under a condition row (the "Choose a field" state): the
 * path is typed — there is no pick list — and Apply commits it to the row.
 * Drafts locally, so a half-typed path never compiles.
 */
import { useState } from "react";
import { Button } from "../../ui/button";
import { Input } from "../../ui/input";

export function RowFieldPicker({
  path,
  onApply,
  onCancel,
}: {
  /** the row's current path (the draft's initial value) */
  path: string;
  /** commits the typed path (empty = clear the row's field) */
  onApply: (path: string) => void;
  onCancel: () => void;
}) {
  const [draft, setDraft] = useState(path);

  return (
    <div className="grid gap-1.5 rounded-xl border border-border bg-popover p-2 shadow-lg ring-1 ring-foreground/5">
      {/* the panel opened on click; the input is its primary control */}
      <Input
        autoFocus
        value={draft}
        placeholder="Type a field, for example payload.event"
        className="font-mono text-[12px]"
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            onApply(draft);
          }
          if (e.key === "Escape") {
            e.preventDefault();
            onCancel();
          }
        }}
      />
      <div className="flex items-center justify-end gap-1">
        <Button
          variant="ghost"
          size="xs"
          className="text-muted-foreground"
          onClick={onCancel}
        >
          Cancel
        </Button>
        <Button variant="secondary" size="xs" onClick={() => onApply(draft)}>
          Apply
        </Button>
      </div>
    </div>
  );
}
