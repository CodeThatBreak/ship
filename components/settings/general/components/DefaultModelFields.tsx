'use client';
import { Field, FieldDescription, FieldLabel } from '@/components/ui/field';
import { ModelSelector } from '@/components/modelSelector/ModelSelector';
import type { ModelChoice } from '@/types/modelSpec';
import { MODEL_FALLBACK_NOTE } from '../constants';

/**
 * The default-model picker: the standalone model selector (scrollable model
 * list with the selected model's parameters — fast mode, effort, … — below
 * it in the same popover) bound to the stored default spec. Props are
 * primitives + one stable callback so this stays re-render-safe
 * (AGENTS.md §2.5). The selector's own × clears back to the account/env
 * default.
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
  return (
    <div>
      <Field>
        <FieldLabel>Default model</FieldLabel>
        <FieldDescription>
          Used for every agent run unless a different model is picked when running a node. Set its parameters
          (fast mode, effort, …) in the picker, below the model list.
        </FieldDescription>
        <div className="flex gap-2 items-center flex-wrap mt-2">
          <ModelSelector value={choice} onChange={onSave} disabled={saving} />
          {source === 'fallback' && <span className="text-[12px] text-muted-foreground">{MODEL_FALLBACK_NOTE}</span>}
        </div>
      </Field>
    </div>
  );
};
