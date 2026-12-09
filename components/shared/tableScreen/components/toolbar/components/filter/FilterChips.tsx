import { Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { TABLE_SCREEN_ACTION } from '../../../../constants/action';
import type { TableScreenChromeAction } from '../../../../types/action';
import { FilterChip } from './FilterChip';
import { FilterMenu } from './FilterMenu';
import { buildAppliedFilters } from './utils/filter';
import type { TableFilterGroup } from './types/filter';

/**
 * The applied-filter band under the toolbar: one editable chip per group,
 * a "+" that reopens the full menu, and an optional "Clear all".
 */
export function FilterChips({
  groups,
  showClearFilters,
  onAction,
}: {
  groups?: readonly TableFilterGroup[];
  showClearFilters?: boolean;
  onAction: (action: TableScreenChromeAction) => void;
}) {
  if (!groups || groups.length === 0) return null;

  const applied = buildAppliedFilters(groups);
  if (applied.length === 0) return null;

  return (
    <div className="mx-4 mb-2 flex flex-wrap items-center gap-2 overflow-x-auto rounded-lg bg-muted/30 px-3 py-2">
      {applied.map(filter => (
        <FilterChip key={filter.id} filter={filter} onAction={onAction} />
      ))}
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label="Add filter"
              className="text-muted-foreground hover:text-foreground"
            >
              <Plus size={13} />
            </Button>
          }
        />
        <FilterMenu groups={groups} onAction={onAction} />
      </DropdownMenu>
      {showClearFilters && (
        <Button
          variant="ghost"
          size="xs"
          onClick={() => onAction({ type: TABLE_SCREEN_ACTION.FILTERS_CLEARED, payload: {} })}
          className="ml-auto text-muted-foreground hover:text-foreground"
        >
          Clear all
        </Button>
      )}
    </div>
  );
}
