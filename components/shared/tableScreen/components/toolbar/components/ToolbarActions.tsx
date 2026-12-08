import { RotateCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { FilterButton } from './filter/FilterButton';
import { ToolbarActionButton } from './ToolbarActionButton';
import type { TableFilterGroup } from './filter/types/filter';
import type { TableToolbarAction } from '../types/toolbar';

/**
 * The toolbar's right cluster: caller-supplied icon actions, then filter,
 * then refresh. Each renders only when configured.
 */
export function ToolbarActions({
  actions,
  filterGroups,
  onRefresh,
  refreshing = false,
}: {
  actions?: readonly TableToolbarAction[];
  filterGroups?: readonly TableFilterGroup[];
  onRefresh?: () => void;
  refreshing?: boolean;
}) {
  return (
    <div className="flex shrink-0 items-center gap-1">
      {filterGroups && filterGroups.length > 0 && <FilterButton groups={filterGroups} />}
      {onRefresh && (
        <Button variant="outline" size="icon-sm" aria-label="Refresh" onClick={onRefresh} disabled={refreshing}>
          {refreshing ? <Spinner className="size-3" /> : <RotateCw className="size-3.5" />}
        </Button>
      )}
      {actions?.map(action => (
        <ToolbarActionButton key={action.id} action={action} />
      ))}
    </div>
  );
}
