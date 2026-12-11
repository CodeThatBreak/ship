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
import { Switch } from '@/components/ui/switch';
import type { TableScreenChromeAction } from '../../../../types/action';
import type { TableGroupBySelection } from '../../types/toolbar';
import { GroupByLevelRow } from './GroupByLevelRow';
import { addGroupLevel, groupByChangedAction, nextAvailableGroupId, reorderGroupLevel } from './utils/groupBy';

/**
 * The group-by editor shown from the toolbar settings popover: one row per
 * nesting level (outermost first), an "Add grouping" affordance for the
 * next unused field, and the footer settings — "Show empty groups" and
 * "Clear all". Rows reorder by dragging the grip handle (@dnd-kit sortable;
 * pointer + keyboard sensors, grip-only activation so the selects and
 * buttons stay clickable). Every edit dispatches
 * `GROUP_BY_CHANGED` with the full selection plus the empty-groups setting.
 */
export function GroupByPanel({
  groupBy,
  onAction,
}: {
  groupBy: TableGroupBySelection;
  onAction: (action: TableScreenChromeAction) => void;
}) {
  const { options, selectedIds } = groupBy;
  const showEmptyGroups = groupBy.showEmptyGroups ?? false;

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );

  const dispatch = (groupIds: readonly string[], nextShowEmptyGroups: boolean) =>
    onAction(groupByChangedAction(groupIds, nextShowEmptyGroups));

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const fromIndex = selectedIds.indexOf(String(active.id));
    const toIndex = selectedIds.indexOf(String(over.id));
    if (fromIndex === -1 || toIndex === -1) return;
    dispatch(reorderGroupLevel(selectedIds, fromIndex, toIndex), showEmptyGroups);
  };

  const canAdd = nextAvailableGroupId(options, selectedIds) !== null;
  const canClear = selectedIds.length > 0 || showEmptyGroups;

  return (
    <div>
      <div className="px-5 pt-4 pb-3">
        <h3 className="text-[15px] font-semibold">Group by</h3>
        <p className="text-[13px] text-muted-foreground">Rows nest in this order</p>
      </div>

      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
        <SortableContext items={[...selectedIds]} strategy={verticalListSortingStrategy}>
          <div className="flex flex-col gap-2.5 px-4">
            {selectedIds.length === 0 ? (
              <p className="px-1 pb-1 text-sm text-muted-foreground">No grouping — rows are shown flat.</p>
            ) : (
              selectedIds.map((optionId, index) => (
                <GroupByLevelRow
                  key={optionId}
                  options={options}
                  selectedIds={selectedIds}
                  showEmptyGroups={showEmptyGroups}
                  index={index}
                  onAction={onAction}
                />
              ))
            )}
          </div>
        </SortableContext>
      </DndContext>

      <div className="px-4 pt-3 pb-4">
        <Button
          type="button"
          variant="outline"
          className="h-10 w-full border-dashed text-sm"
          disabled={!canAdd}
          onClick={() => dispatch(addGroupLevel(options, selectedIds), showEmptyGroups)}
        >
          <Plus className="size-4" />
          Add grouping
        </Button>
      </div>

      <div className="flex items-center justify-between border-t border-border px-5 py-3.5">
        <div className="flex items-center gap-2.5">
          <Switch
            aria-label="Show empty groups"
            checked={showEmptyGroups}
            onCheckedChange={checked => dispatch(selectedIds, checked)}
          />
          <span className="text-sm font-medium">Show empty groups</span>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="text-sm font-medium"
          disabled={!canClear}
          onClick={() => dispatch([], false)}
        >
          Clear all
        </Button>
      </div>
    </div>
  );
}
