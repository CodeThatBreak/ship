"use client";
/**
 * One condition row as chips: `[field] is [value]` with a remove button, and
 * an inline editor panel for the segment being edited. An empty row opens on
 * the field editor; applying a field hands over to the op/value editor.
 */
import { useState } from "react";
import { Trash2 } from "lucide-react";
import { Button } from "../../ui/button";
import { cn } from "@/lib/utils";
import { CONDITION_OPS, CONDITION_OP_LABELS } from "./constants";
import { RowConditionEditor } from "./RowConditionEditor";
import { RowFieldPicker } from "./RowFieldPicker";
import type { ConditionRow } from "../conditionGrammar";
import type { PreviewScope } from "./types";

export function ConditionRowEditor({
  row,
  index,
  templateId,
  scope,
  onPatch,
  onRemove,
}: {
  row: ConditionRow;
  index: number;
  templateId?: string;
  scope: PreviewScope;
  onPatch: (index: number, patch: Partial<ConditionRow>) => void;
  onRemove: (index: number, row: ConditionRow) => void;
}) {
  // a fresh row starts on the field editor; populated rows start closed
  const [editing, setEditing] = useState<"field" | "cond" | null>(
    row.path.trim() ? null : "field",
  );
  const needsValue = CONDITION_OPS.find((o) => o.value === row.op)?.needsValue;

  const applyField = (path: string) => {
    onPatch(index, { path });
    if (path.trim()) setEditing("cond");
    else setEditing(null);
  };

  return (
    <div className="grid gap-1.5">
      <div className="flex flex-wrap items-center gap-1.5">
        {/* the field: a filled chip when set, an outlined prompt when empty */}
        <Button
          variant="ghost"
          size="sm"
          aria-expanded={editing === "field"}
          onClick={() => setEditing(editing === "field" ? null : "field")}
          className={cn(
            "h-7 min-w-0 max-w-full rounded-md px-2 font-mono text-[12px] font-normal",
            row.path.trim()
              ? "bg-info/10 text-info hover:bg-info/20"
              : "border border-dashed border-info/40 text-info/70 hover:bg-info/10",
          )}
        >
          <span className="truncate">
            {row.path.trim() || "Choose a field"}
          </span>
        </Button>
        {row.path.trim() && (
          <>
            <Button
              variant="ghost"
              size="xs"
              aria-expanded={editing === "cond"}
              title="Change the comparison"
              onClick={() => setEditing("cond")}
              className="h-7 px-1 text-[12px] font-normal text-muted-foreground"
            >
              {CONDITION_OP_LABELS[row.op]}
            </Button>
            {needsValue && (
              <Button
                variant="ghost"
                size="sm"
                aria-expanded={editing === "cond"}
                onClick={() => setEditing("cond")}
                className={cn(
                  "h-7 min-w-0 max-w-[160px] rounded-md px-2 font-mono text-[12px] font-normal",
                  row.value.trim()
                    ? "bg-info/10 text-info hover:bg-info/20"
                    : "border border-dashed border-info/40 text-info/70 hover:bg-info/10",
                )}
              >
                <span className="truncate">
                  {row.value.trim() || "Type a value"}
                </span>
              </Button>
            )}
          </>
        )}
        <Button
          variant="ghost"
          size="sm"
          className="ml-auto shrink-0 text-muted-foreground"
          title="Remove condition"
          onClick={() => onRemove(index, row)}
        >
          <Trash2 size={12} />
        </Button>
      </div>
      {editing === "field" && (
        <RowFieldPicker
          path={row.path}
          onApply={applyField}
          onCancel={() => setEditing(null)}
        />
      )}
      {editing === "cond" && (
        <RowConditionEditor
          row={row}
          templateId={templateId}
          scope={scope}
          onApply={(patch) => {
            onPatch(index, patch);
            setEditing(null);
          }}
          onCancel={() => setEditing(null)}
        />
      )}
    </div>
  );
}
