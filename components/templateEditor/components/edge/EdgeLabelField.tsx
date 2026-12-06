/**
 * The edge's label field: for a decision source, the branch label is
 * quick-picked from the source contract's choices (the picked chip
 * highlights); any other edge gets a free-form label (usually left empty).
 */
import { Button } from '../../../ui/button';
import { TextField } from '../../../ui/formFields/TextField';
import { cn } from '@/lib/utils';

export function EdgeLabelField({
  label,
  decision,
  choices,
  readonly,
  onLabelChange,
}: {
  label: string | null;
  decision: boolean;
  /** the decision's pickable branch labels (null for non-decision edges) */
  choices: { label: string; description?: string; condition?: string }[] | null;
  readonly: boolean;
  /** delegates to the parent's edge patch ({ label }) */
  onLabelChange: (label: string | null) => void;
}) {
  const pickableChoices = decision && choices ? choices : [];
  return (
    <TextField
      id="edge-label"
      label={<>Label {decision && <span className="text-warning">required for decision branches</span>}</>}
      value={label ?? ''}
      placeholder={decision ? 'Choose a branch' : 'Decision A'}
      disabled={readonly}
      onChange={value => onLabelChange(value || null)}
      labelSuffix={
        pickableChoices.length > 0 && (
          <div className="flex gap-1 flex-wrap">
            {pickableChoices.map(c => (
              <Button
                key={c.label}
                disabled={readonly}
                title={c.description}
                onClick={() => onLabelChange(c.label)}
                variant="outline"
                size="xs"
                className={cn(
                  'rounded-md text-[11.5px]',
                  label === c.label
                    ? 'border-violet-500 bg-violet-500/10 text-violet-300'
                    : 'text-muted-foreground hover:text-foreground'
                )}
              >
                {c.label}
              </Button>
            ))}
          </div>
        )
      }
    />
  );
}
