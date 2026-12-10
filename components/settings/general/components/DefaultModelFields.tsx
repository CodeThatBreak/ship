'use client';
import { useCallback } from 'react';
import { Field, FieldDescription, FieldLabel } from '@/components/ui/field';
import { Button } from '@/components/ui/button';
import ModelSelector from '@/components/chat/modelSelector/ModelSelector';
import type { ModelChoice } from '@/types/modelSpec';
import { MODEL_FALLBACK_NOTE } from '../constants';

/**
 * The default-model picker: the shared model selector (model + its Options
 * parameter menu — fast mode, effort, …) bound to the stored default spec.
 * Props are primitives + one stable callback so this stays re-render-safe
 * (AGENTS.md §2.5). Clearing returns to the account/env default.
 */
export const DefaultModelFields = ({
  choice,
  source,
  saving,
  onSave,
}: {
  choice: ModelChoice | null;
  source: string | null;
  saving?: boolean;
  onSave: (value: ModelChoice | null) => void;
}) => {
  const clear = useCallback(() => onSave(null), [onSave]);

  return (
    <div>
      <Field>
        <FieldLabel>Default model</FieldLabel>
        <FieldDescription>
          Used for every agent run unless a different model is picked when running a node. Use Options to set the
          model parameters (fast mode, effort, …) alongside the model.
        </FieldDescription>
        <div className="flex gap-2 items-center flex-wrap mt-2">
          <ModelSelector value={choice} onChange={onSave} disabled={saving} />
          {choice && (
            <Button
              size="sm"
              variant="ghost"
              disabled={saving}
              onClick={clear}
              title="Clear the stored default — runs fall back to the account/env default model"
            >
              Clear
            </Button>
          )}
          {source === 'fallback' && <span className="text-[12px] text-muted-foreground">{MODEL_FALLBACK_NOTE}</span>}
        </div>
      </Field>
    </div>
  );
};
