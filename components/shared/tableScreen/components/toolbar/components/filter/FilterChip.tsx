import { ChevronDown, X } from 'lucide-react';
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { FilterOptionItem } from './FilterOptionItem';
import type { AppliedTableFilter } from './types/filter';

/** One applied filter as a segmented chip: `Group | is | value | ×`. The value
 *  is a menu trigger so the group's selection can be edited in place. */
export function FilterChip({ filter }: { filter: AppliedTableFilter }) {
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
            <FilterOptionItem key={option.id} option={option} />
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
      <button
        type="button"
        aria-label={`Remove filter: ${filter.groupLabel} is ${filter.value}`}
        onClick={filter.onRemove}
        className="flex h-full w-6 shrink-0 items-center justify-center border-l border-border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
      >
        <X size={11} />
      </button>
    </span>
  );
}
