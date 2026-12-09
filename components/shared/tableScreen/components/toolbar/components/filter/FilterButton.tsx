import { ListFilter } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import type { TableScreenChromeAction } from '../../../../types/action';
import { FilterMenu } from './FilterMenu';
import { countAppliedFilters } from './utils/filter';
import type { TableFilterGroup } from './types/filter';

/** Filter icon with its applied-count badge, opening the nested filter menu. */
export function FilterButton({
  groups,
  onAction,
}: {
  groups: readonly TableFilterGroup[];
  onAction: (action: TableScreenChromeAction) => void;
}) {
  const appliedCount = countAppliedFilters(groups);

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button variant="outline" size="icon-sm" aria-label="Filter" className="relative">
            <ListFilter className="size-3.5" />
            {appliedCount > 0 && (
              <span className="absolute -top-0.5 -right-0.5 flex size-3.5 items-center justify-center rounded-full bg-primary text-[9px] font-semibold text-primary-foreground">
                {appliedCount}
              </span>
            )}
          </Button>
        }
      />
      <FilterMenu groups={groups} onAction={onAction} />
    </DropdownMenu>
  );
}
