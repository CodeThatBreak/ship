'use client';

import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { GripVertical, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { cn } from '@/lib/utils';
import type { TableScreenChromeAction } from '../../../../types/action';
import type { TableGroupByOption } from '../../types/toolbar';
import { groupByChangedAction, removeGroupLevel, setGroupLevelField } from './utils/groupBy';

const ICON_BUTTON_CLASS = 'h-9 w-9 shrink-0';

/**
 * One nesting level in the group-by panel: drag grip (the dnd-kit activator,
 * so pointer drags from the grip can't fight the select/button), level-
 * number badge, field select and remove. Every edit dispatches
 * `GROUP_BY_CHANGED` with the panel's ordered selection; fields already used
 * by other levels are disabled in the select.
 */
export function GroupByLevelRow({
  options,
  selectedIds,
  showEmptyGroups,
  index,
  onAction,
}: {
  options: readonly TableGroupByOption[];
  selectedIds: readonly string[];
  showEmptyGroups: boolean;
  index: number;
  onAction: (action: TableScreenChromeAction) => void;
}) {
  const optionId = selectedIds[index];
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({
    id: optionId ?? '',
  });

  if (optionId === undefined) return null;

  const currentOption = options.find(option => option.id === optionId);
  if (!currentOption) return null;

  const dispatch = (groupIds: readonly string[]) => onAction(groupByChangedAction(groupIds, showEmptyGroups));

  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={cn('relative flex items-center gap-2', isDragging && 'z-10 opacity-60')}
    >
      <span
        ref={setActivatorNodeRef}
        {...attributes}
        {...listeners}
        aria-label={`Drag to reorder ${currentOption.label}`}
        title="Drag to reorder"
        className="flex w-5 shrink-0 cursor-grab touch-none items-center justify-center text-muted-foreground/60 outline-none active:cursor-grabbing focus-visible:text-foreground"
      >
        <GripVertical className="size-4" />
      </span>
      <span
        aria-hidden="true"
        className="flex size-6 shrink-0 items-center justify-center rounded-md bg-primary text-[13px] font-semibold text-primary-foreground"
      >
        {index + 1}
      </span>
      <Select
        value={optionId}
        onValueChange={value => {
          if (value === null) return;
          dispatch(setGroupLevelField(selectedIds, index, value));
        }}
      >
        <SelectTrigger aria-label={`Grouping level ${index + 1} field`} className="h-9 min-w-0 flex-1">
          <SelectValue>{currentOption.label}</SelectValue>
        </SelectTrigger>
        <SelectContent>
          {options.map(option => (
            <SelectItem
              key={option.id}
              value={option.id}
              disabled={option.id !== optionId && selectedIds.includes(option.id)}
            >
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Button
        type="button"
        variant="outline"
        size="icon"
        aria-label={`Remove ${currentOption.label} grouping`}
        title="Remove grouping"
        className={cn(ICON_BUTTON_CLASS, 'hover:text-destructive')}
        onClick={() => dispatch(removeGroupLevel(selectedIds, index))}
      >
        <X className="size-4" />
      </Button>
    </div>
  );
}
