"use client";
/**
 * The condition editor under a row (the op/value editing state): the ops as
 * selectable word chips, the value input with the field's sample value as a
 * hint, and Apply/Cancel. Drafts locally — nothing compiles until Apply, so
 * a half-typed value never reaches the expression.
 */
import { useEffect, useState } from "react";
import { Button } from "../../ui/button";
import { Input } from "../../ui/input";
import { cn } from "@/lib/utils";
import { CONDITION_OPS } from "./constants";
import { useExpressionPreview } from "./useExpressionPreview";
import type { ConditionOp, ConditionRow } from "../conditionGrammar";
import type { PreviewScope } from "./types";

/** The sample value as display text (the same shaping the preview line uses). */
const renderSample = (v: unknown): string => {
  if (v === null) return "null";
  if (typeof v === "string") return JSON.stringify(v);
  if (typeof v === "object") return JSON.stringify(v);
  return String(v);
};

export function RowConditionEditor({
  row,
  templateId,
  scope,
  onApply,
  onCancel,
}: {
  row: ConditionRow;
  templateId?: string;
  scope: PreviewScope;
  onApply: (patch: Partial<ConditionRow>) => void;
  onCancel: () => void;
}) {
  const [op, setOp] = useState<ConditionOp>(row.op);
  const [value, setValue] = useState(row.value);
  const needsValue = CONDITION_OPS.find((o) => o.value === op)?.needsValue ?? true;

  // the sample value the field holds in the sample context ("acme/web") —
  // fetched only while the panel is open
  const { state: sample } = useExpressionPreview(row.path, { templateId, scope });

  useEffect(() => {
    // switching to an op that takes no value drops the stale draft
    if (!needsValue) setValue("");
  }, [needsValue]);

  const apply = () => {
    // patchRow re-infers the value's kind from the text; an op that takes no
    // value clears the draft so the compile never sees a stale rhs
    onApply({ op, value: needsValue ? value : "" });
  };

  return (
    <div className="grid gap-1.5 rounded-xl border border-border bg-popover p-2 shadow-lg ring-1 ring-foreground/5">
      <div className="flex flex-wrap items-center gap-1">
        {CONDITION_OPS.map((o) => (
          <Button
            key={o.value}
            variant="ghost"
            size="xs"
            aria-pressed={o.value === op}
            onClick={() => setOp(o.value)}
            className={cn(
              "rounded-md px-2 text-[12px] font-normal",
              o.value === op
                ? "bg-info/10 text-info ring-1 ring-inset ring-info/30 hover:bg-info/20"
                : "text-muted-foreground hover:bg-muted/60 hover:text-foreground",
            )}
          >
            {o.label}
          </Button>
        ))}
      </div>
      {needsValue && (
        <Input
          value={value}
          placeholder="Type a value"
          className="font-mono text-[12px]"
          autoFocus
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              apply();
            }
            if (e.key === "Escape") {
              e.preventDefault();
              onCancel();
            }
          }}
        />
      )}
      {needsValue && sample.value !== undefined && !sample.error && (
        <p className="text-[11px] text-muted-foreground m-0 truncate">
          Sample value:{" "}
          <span className="font-mono">{renderSample(sample.value)}</span>
        </p>
      )}
      <div className="flex items-center justify-end gap-1 pt-0.5">
        <Button
          variant="ghost"
          size="xs"
          className="text-muted-foreground"
          onClick={onCancel}
        >
          Cancel
        </Button>
        <Button variant="secondary" size="xs" onClick={apply}>
          Apply
        </Button>
      </div>
    </div>
  );
}
