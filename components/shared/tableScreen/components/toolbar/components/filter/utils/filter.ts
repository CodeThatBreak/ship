import type { AppliedTableFilter, TableFilterGroup } from '../types/filter';

/** One chip per group with checked options: a single value renders as-is,
 *  several collapse into `first +N` (editable from the chip's menu). */
export function buildAppliedFilters(groups: readonly TableFilterGroup[]): AppliedTableFilter[] {
  return groups.flatMap(group => {
    const checked = group.options.filter(option => option.checked);
    if (checked.length === 0) return [];
    const first = checked[0];
    return [
      {
        id: `group:${group.id}`,
        group,
        groupLabel: group.label,
        value: checked.length === 1 ? first.label : `${first.label} +${checked.length - 1}`,
        icon: first.icon,
        onRemove: () => checked.forEach(option => option.onToggle()),
      },
    ];
  });
}

/** How many filter options are selected across every group (the icon badge). */
export function countAppliedFilters(groups: readonly TableFilterGroup[]): number {
  return groups.reduce((count, group) => count + group.options.filter(option => option.checked).length, 0);
}
