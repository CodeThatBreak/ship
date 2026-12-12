'use client';
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import { SortableContext, sortableKeyboardCoordinates, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { FIELD_KIND_LABELS, FIELD_MAPPING_COPY } from '@/components/settings/integrations/constants/fieldMapping';
import type { TaskFieldKind, TaskMappingRule } from '@/modules/taskMapping/types';
import type { MappingRuleErrors } from '@/components/settings/integrations/utils/fieldMappingValidation';
import { MappingRuleRow } from './MappingRuleRow';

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
  onReorder: (kind: TaskFieldKind, fromIndex: number, toIndex: number) => void;
};

/** One field kind's ordered rule list, shown under its tab: sortable rows
 *  (grip-only drag activation, pointer + keyboard sensors — the group-by
 *  panel's setup) and a dashed full-width add control. Row order is
 *  significant (first match wins). */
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
  onReorder,
}: MappingKindSectionProps) => {
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const fromIndex = Number(String(active.id).split(':')[1]);
    const toIndex = Number(String(over.id).split(':')[1]);
    if (Number.isNaN(fromIndex) || Number.isNaN(toIndex)) return;
    onReorder(kind, fromIndex, toIndex);
  };

  return (
    <section aria-label={FIELD_KIND_LABELS[kind]} className="grid gap-2.5">
      {kindError && (
        <p role="alert" className="text-[12.5px] text-destructive">
          {kindError}
        </p>
      )}
      {rules.length === 0 ? (
        <p className="text-[12.5px] text-muted-foreground">{FIELD_MAPPING_COPY.EMPTY_SECTION}</p>
      ) : (
        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
          <SortableContext
            items={rules.map((_, index) => `${kind}:${index}`)}
            strategy={verticalListSortingStrategy}
          >
            <div className="grid gap-2">
              {rules.map((rule, index) => (
                <MappingRuleRow
                  // rows are fully controlled (value from the draft, no local
                  // state), so the position is a stable-enough key across edits
                  key={index}
                  kind={kind}
                  index={index}
                  rule={rule}
                  errors={ruleErrors[index]}
                  onPatternChange={onPatternChange}
                  onTargetChange={onTargetChange}
                  onRemove={onRemove}
                />
              ))}
            </div>
          </SortableContext>
        </DndContext>
      )}
      <Button
        type="button"
        variant="outline"
        className="h-10 w-full border-dashed text-sm"
        disabled={!canAdd}
        onClick={() => onAdd(kind)}
      >
        <Plus className="size-4" />
        {FIELD_MAPPING_COPY.ADD_RULE}
      </Button>
    </section>
  );
};
