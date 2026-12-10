'use client';
import { ArrowDown, ArrowUp, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { SelectField } from '@/components/ui/formFields/SelectField';
import { TextField } from '@/components/ui/formFields/TextField';
import { CANONICAL_LABELS_BY_KIND, FIELD_MAPPING_COPY } from '@/components/settings/integrations/constants/fieldMapping';
import type { TaskFieldKind, TaskMappingRule } from '@/modules/taskMapping/types';
import type { MappingRuleErrors } from '@/components/settings/integrations/utils/fieldMappingValidation';

type MoveOffset = -1 | 1;

/** One ordered rule row: `[pattern input] → [canonical select]` plus the
 *  order index and the reorder/remove controls. Fully controlled — values
 *  come from the draft config, edits dispatch up with the row index. */
export const MappingRuleRow = ({
  kind,
  index,
  rule,
  errors,
  isFirst,
  isLast,
  onPatternChange,
  onTargetChange,
  onRemove,
  onMove,
}: {
  kind: TaskFieldKind;
  index: number;
  rule: TaskMappingRule;
  errors?: MappingRuleErrors;
  isFirst: boolean;
  isLast: boolean;
  onPatternChange: (kind: TaskFieldKind, index: number, pattern: string) => void;
  onTargetChange: (kind: TaskFieldKind, index: number, target: string) => void;
  onRemove: (kind: TaskFieldKind, index: number) => void;
  onMove: (kind: TaskFieldKind, index: number, offset: MoveOffset) => void;
}) => {
  const targetOptions = Object.entries(CANONICAL_LABELS_BY_KIND[kind]).map(([value, label]) => ({ value, label }));

  return (
    <div className="flex items-start gap-1.5">
      <span
        aria-hidden
        className="mt-1.5 grid size-5 shrink-0 place-items-center rounded-md bg-white/[0.06] font-mono text-[11px] text-muted-foreground"
      >
        {index + 1}
      </span>
      <TextField
        id={`mapping-${kind}-${index}-pattern`}
        label={<span className="sr-only">{FIELD_MAPPING_COPY.PATTERN_LABEL}</span>}
        value={rule.pattern}
        onChange={value => onPatternChange(kind, index, value)}
        placeholder={FIELD_MAPPING_COPY.PATTERN_PLACEHOLDER}
        error={errors?.pattern}
        className="min-w-0 flex-1"
      />
      <SelectField
        id={`mapping-${kind}-${index}-target`}
        label={<span className="sr-only">{FIELD_MAPPING_COPY.TARGET_LABEL}</span>}
        value={rule.target}
        options={targetOptions}
        onValueChange={value => onTargetChange(kind, index, value)}
        error={errors?.target}
        triggerClassName="w-36 shrink-0"
      />
      <div className="flex shrink-0 items-center gap-0.5 pt-1">
        <Button
          size="icon-xs"
          variant="ghost"
          aria-label={FIELD_MAPPING_COPY.MOVE_UP}
          disabled={isFirst}
          onClick={() => onMove(kind, index, -1)}
        >
          <ArrowUp size={12} />
        </Button>
        <Button
          size="icon-xs"
          variant="ghost"
          aria-label={FIELD_MAPPING_COPY.MOVE_DOWN}
          disabled={isLast}
          onClick={() => onMove(kind, index, 1)}
        >
          <ArrowDown size={12} />
        </Button>
        <Button
          size="icon-xs"
          variant="ghost"
          aria-label={FIELD_MAPPING_COPY.REMOVE_RULE}
          className="text-muted-foreground hover:text-destructive"
          onClick={() => onRemove(kind, index)}
        >
          <X size={12} />
        </Button>
      </div>
    </div>
  );
};