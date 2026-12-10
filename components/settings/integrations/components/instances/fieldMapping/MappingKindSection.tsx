'use client';
import { Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { FIELD_KIND_LABELS, FIELD_MAPPING_COPY } from '@/components/settings/integrations/constants/fieldMapping';
import type { TaskFieldKind, TaskMappingRule } from '@/modules/taskMapping/types';
import type { MappingRuleErrors } from '@/components/settings/integrations/utils/fieldMappingValidation';
import { MappingRuleRow } from './MappingRuleRow';

type MoveOffset = -1 | 1;

type MappingKindSectionProps = {
  kind: TaskFieldKind;
  rules: TaskMappingRule[];
  /** Inline errors for this kind's rows, keyed by row index. */
  ruleErrors: Record<number, MappingRuleErrors>;
  /** Kind-level error (e.g. the per-kind rule cap). */
  kindError?: string;
  canAdd: boolean;
  onAdd: (kind: TaskFieldKind) => void;
  onPatternChange: (kind: TaskFieldKind, index: number, pattern: string) => void;
  onTargetChange: (kind: TaskFieldKind, index: number, target: string) => void;
  onRemove: (kind: TaskFieldKind, index: number) => void;
  onMove: (kind: TaskFieldKind, index: number, offset: MoveOffset) => void;
};

/** One field kind's ordered rule list — heading, rows, add control. Order is
 *  significant (first match wins); the rows carry their 1-based index. */
export const MappingKindSection = ({
  kind,
  rules,
  ruleErrors,
  kindError,
  canAdd,
  onAdd,
  onPatternChange,
  onTargetChange,
  onRemove,
  onMove,
}: MappingKindSectionProps) => (
  <section aria-label={FIELD_KIND_LABELS[kind]} className="grid gap-2">
    <div className="flex items-center justify-between">
      <h4 className="text-[13px] font-semibold">{FIELD_KIND_LABELS[kind]}</h4>
      {canAdd && (
        <Button size="xs" variant="ghost" onClick={() => onAdd(kind)}>
          <Plus size={12} /> {FIELD_MAPPING_COPY.ADD_RULE}
        </Button>
      )}
    </div>
    {kindError && (
      <p role="alert" className="text-[12.5px] text-destructive">
        {kindError}
      </p>
    )}
    {rules.length === 0 ? (
      <p className="text-[12.5px] text-muted-foreground">{FIELD_MAPPING_COPY.EMPTY_SECTION}</p>
    ) : (
      <div className="grid gap-1.5">
        {rules.map((rule, index) => (
          <MappingRuleRow
            // rows are fully controlled (value from the draft, no local
            // state), so the position is a stable-enough key across edits
            key={index}
            kind={kind}
            index={index}
            rule={rule}
            errors={ruleErrors[index]}
            isFirst={index === 0}
            isLast={index === rules.length - 1}
            onPatternChange={onPatternChange}
            onTargetChange={onTargetChange}
            onRemove={onRemove}
            onMove={onMove}
          />
        ))}
      </div>
    )}
  </section>
);