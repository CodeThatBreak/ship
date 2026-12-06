"use client";
import { Button } from "../../ui/button";
import { ExpressionInput } from "./ExpressionInput";
import {
  DEFAULT_RAW_SCOPE_HINT,
  RAW_EXPRESSION_PLACEHOLDER,
  RAW_SCOPE_HINTS,
} from "./constants";
import type { VarGroup } from "../variables";
import type { DecomposedCondition } from "./useConditionState";
import type { PreviewScope } from "./types";

export const ConditionRawEditor = ({
  rawDraft,
  rawDecomposed,
  varGroups,
  templateId,
  scope,
  placeholder,
  onEdit,
  onCommit,
  onBuildVisually,
}: {
  rawDraft: string;
  rawDecomposed: DecomposedCondition | null;
  varGroups?: VarGroup[];
  templateId?: string;
  scope: PreviewScope;
  placeholder?: string;
  onEdit: (v: string) => void;
  onCommit: () => void;
  onBuildVisually: () => void;
}) => {
  // the structured builder can only re-adopt expressions it can decompose —
  // the way back exists exactly then (otherwise it would drop the draft)
  const rawHint = RAW_SCOPE_HINTS[scope] ?? DEFAULT_RAW_SCOPE_HINT;
  return (
    <div className="grid gap-1.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11.5px] text-muted-foreground">Raw expression</span>
        {rawDecomposed && (
          <Button
            variant="link"
            size="xs"
            className="h-auto px-0 text-info"
            onClick={onBuildVisually}
          >
            Back to builder
          </Button>
        )}
      </div>
      <ExpressionInput
        value={rawDraft}
        onChange={onEdit}
        onBlur={onCommit}
        varGroups={varGroups}
        templateId={templateId}
        scope={scope}
        rows={3}
        placeholder={placeholder ?? RAW_EXPRESSION_PLACEHOLDER}
        showValid
      />
      <p className="text-[11px] text-muted-foreground m-0">{rawHint}</p>
    </div>
  );
};
