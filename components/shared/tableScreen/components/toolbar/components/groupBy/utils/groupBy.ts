import { TABLE_SCREEN_ACTION } from '../../../../../constants/action';
import type { TableScreenChromeAction } from '../../../../../types/action';

/** The `GROUP_BY_CHANGED` dispatch for a panel edit: the new ordered
 *  selection plus the panel's current "show empty groups" setting. */
export function groupByChangedAction(
  groupIds: readonly string[],
  showEmptyGroups: boolean
): Extract<TableScreenChromeAction, { type: typeof TABLE_SCREEN_ACTION.GROUP_BY_CHANGED }> {
  return {
    type: TABLE_SCREEN_ACTION.GROUP_BY_CHANGED,
    payload: { groupIds, showEmptyGroups },
  };
}

/** The first option not already used as a level, or `null` when every
 *  option is in the selection. */
export function nextAvailableGroupId(
  options: readonly { id: string }[],
  selectedIds: readonly string[]
): string | null {
  for (const option of options) {
    if (!selectedIds.includes(option.id)) return option.id;
  }
  return null;
}

/** Append the next unused option as the new innermost level (no-op when
 *  every option is already selected). */
export function addGroupLevel(options: readonly { id: string }[], selectedIds: readonly string[]): readonly string[] {
  const nextId = nextAvailableGroupId(options, selectedIds);
  if (nextId === null) return selectedIds;
  return [...selectedIds, nextId];
}

/** Remove the level at `index`; deeper levels promote one position up. */
export function removeGroupLevel(selectedIds: readonly string[], index: number): readonly string[] {
  return selectedIds.filter((_, i) => i !== index);
}

/** Move the level at `fromIndex` to `toIndex` (drag-and-drop reorder). */
export function reorderGroupLevel(
  selectedIds: readonly string[],
  fromIndex: number,
  toIndex: number
): readonly string[] {
  const moved = selectedIds[fromIndex];
  if (moved === undefined) return selectedIds;
  const next = selectedIds.filter((_, i) => i !== fromIndex);
  next.splice(toIndex, 0, moved);
  return next;
}

/** Replace the field of the level at `index`, keeping its position. */
export function setGroupLevelField(selectedIds: readonly string[], index: number, optionId: string): readonly string[] {
  return selectedIds.map((id, i) => (i === index ? optionId : id));
}
