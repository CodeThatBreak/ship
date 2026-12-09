import { ChevronDown, X } from 'lucide-react';
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { TABLE_SCREEN_ACTION } from '../../../../constants/action';
import type { TableScreenChromeAction } from '../../../../types/action';
import { FilterOptionItem } from './FilterOptionItem';
import type { AppliedTableFilter } from './types/filter';

/** One applied filter as a segmented chip: `Group | is | value | ×`. The value
 *  is a menu trigger so the group's selection can be edited in place; removing
 *  the chip toggles every checked option off through `onAction`. */
export function FilterChip({
  filter,
  onAction,
}: {
  filter: AppliedTableFilter;
  onAction: (action: TableScreenChromeAction) => void;
}) {
  const removeFilter = () =>
    filter.checkedOptions.forEach(option =>
      onAction({
        type: TABLE_SCREEN_ACTION.FILTER_TOGGLED,
        payload: { groupId: filter.group.id, optionId: option.id },
      })
    );

  return (
    <span className="inline-flex h-7 items-center overflow-hidden rounded-full border border-border bg-background text-[12px] shadow-xs">
      <span className="flex h-full items-center pr-2 pl-2.5 text-muted-foreground">{filter.groupLabel}</span>
      <span className="flex h-full items-center border-l border-border px-1.5 text-muted-foreground">is</span>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <button
              type="button"
              aria-label={`Edit filter: ${filter.groupLabel} is ${filter.value}`}
              className="flex h-full items-center gap-1.5 border-l border-border pr-2 pl-2 font-medium transition-colors hover:bg-muted"
            >
              {filter.icon}
              {filter.value}
              <ChevronDown size={11} className="text-muted-foreground" />
            </button>
          }
        />
        <DropdownMenuContent align="start" className="min-w-[160px]">
          {filter.group.options.map(option => (
            <FilterOptionItem key={option.id} groupId={filter.group.id} option={option} onAction={onAction} />
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
      <button
        type="button"
        aria-label={`Remove filter: ${filter.groupLabel} is ${filter.value}`}
        onClick={removeFilter}
        className="flex h-full w-6 shrink-0 items-center justify-center border-l border-border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
      >
        <X size={11} />
      </button>
    </span>
  );
}
