'use client';
import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { GripVertical, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { SelectField } from '@/components/ui/formFields/SelectField';
import { TextField } from '@/components/ui/formFields/TextField';
import { cn } from '@/lib/utils';
import { CANONICAL_LABELS_BY_KIND, FIELD_MAPPING_COPY } from '@/components/settings/integrations/constants/fieldMapping';
import type { TaskFieldKind, TaskMappingRule } from '@/modules/taskMapping/types';
import type { CanonicalTaskIssueType, CanonicalTaskPriority, CanonicalTaskStatus } from '@/constants/taskCanonical';
import { StatusBadge } from '@/components/tasks/components/tasksView/components/cellRenderers/StatusBadge';
import { PriorityBadge } from '@/components/tasks/components/tasksView/components/cellRenderers/PriorityBadge';
import { TypeBadge } from '@/components/tasks/components/tasksView/components/cellRenderers/TypeBadge';
import type { MappingRuleErrors } from '@/components/settings/integrations/utils/fieldMappingValidation';

/** One ordered rule row, styled like the group-by level rows: drag grip (the
 *  dnd-kit activator, so drags can't fight the inputs), order-number badge,
 *  `[pattern input] → [canonical select]`, and remove. Fully controlled —
 *  values come from the draft config, edits dispatch up with the row index.
 *  Rows align to the top (not center) so an inline error under a field grows
 *  downward without shifting the row's controls; the grip/badge/remove top
 *  margins center them on the control line (4px field gap + 32px control). */
export const MappingRuleRow = ({
  kind,
  index,
  rule,
  errors,
  onPatternChange,
  onTargetChange,
  onRemove,
}: {
  kind: TaskFieldKind;
  index: number;
  rule: TaskMappingRule;
  errors?: MappingRuleErrors;
  onPatternChange: (kind: TaskFieldKind, index: number, pattern: string) => void;
  onTargetChange: (kind: TaskFieldKind, index: number, target: string) => void;
  onRemove: (kind: TaskFieldKind, index: number) => void;
}) => {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({
    id: `${kind}:${index}`,
  });
  const targetOptions = Object.entries(CANONICAL_LABELS_BY_KIND[kind]).map(([value, label]) => ({ value, label }));

  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={cn('relative flex flex-wrap items-start gap-2', isDragging && 'z-10 opacity-60')}
    >
      <span
        ref={setActivatorNodeRef}
        {...attributes}
        {...listeners}
        aria-label={`${FIELD_MAPPING_COPY.REORDER_RULE} ${index + 1}`}
        title={FIELD_MAPPING_COPY.REORDER_RULE}
        className="mt-3 flex w-5 shrink-0 cursor-grab touch-none items-center justify-center text-muted-foreground/60 outline-none active:cursor-grabbing focus-visible:text-foreground"
      >
        <GripVertical className="size-4" />
      </span>
      <span
        aria-hidden
        className="mt-2 flex size-6 shrink-0 items-center justify-center rounded-md bg-primary text-[13px] font-semibold text-primary-foreground"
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
        className="min-w-0 flex-1 max-sm:basis-full"
      />
      <SelectField
        id={`mapping-${kind}-${index}-target`}
        label={<span className="sr-only">{FIELD_MAPPING_COPY.TARGET_LABEL}</span>}
        value={rule.target}
        options={targetOptions}
        onValueChange={value => onTargetChange(kind, index, value)}
        error={errors?.target}
        className="w-36 shrink-0"
        renderOption={option => (
          <CanonicalOptionPreview kind={kind} value={option.value} labelText={CANONICAL_LABELS_BY_KIND[kind][option.value]} />
        )}
      />
      <Button
        type="button"
        variant="outline"
        size="icon"
        aria-label={FIELD_MAPPING_COPY.REMOVE_RULE}
        title={FIELD_MAPPING_COPY.REMOVE_RULE}
        className="mt-0.5 h-9 w-9 shrink-0 hover:text-destructive"
        onClick={() => onRemove(kind, index)}
      >
        <X className="size-4" />
      </Button>
    </div>
  );
};

/** A canonical option's icon preview in the target select's dropdown: the
 *  exact glyph the tasks table renders for the value (status glyph, priority
 *  meter, issue-type tile), fill dropped so it reads as a menu row. */
const CanonicalOptionPreview = ({ kind, value, labelText }: { kind: TaskFieldKind; value: string; labelText: string }) => {
  if (kind === 'status') {
    return <StatusBadge status={labelText} canonicalStatus={value as CanonicalTaskStatus} filled={false} />;
  }
  if (kind === 'priority') {
    return <PriorityBadge priority={labelText} canonicalPriority={value as CanonicalTaskPriority} filled={false} />;
  }
  return <TypeBadge issueType={labelText} canonicalIssueType={value as CanonicalTaskIssueType} filled={false} />;
};
