import { RotateCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { TABLE_SCREEN_ACTION } from '../../../constants/action';
import type { TableScreenChromeAction } from '../../../types/action';
import { FilterButton } from './filter/FilterButton';
import { ToolbarActionButton } from './ToolbarActionButton';
import type { TableFilterGroup } from './filter/types/filter';
import type { TableGroupBySelection, TableToolbarAction } from '../types/toolbar';
import { SettingsButton } from './settings/SettingsButton';

/**
 * The toolbar's right cluster: caller-supplied icon actions, then filter,
 * then refresh. Each renders only when configured; every interaction
 * dispatches through `onAction`.
 */
export function ToolbarActions({
  actions,
  filterGroups,
  showRefresh,
  refreshing = false,
  groupBy,
  onAction,
}: {
  actions?: readonly TableToolbarAction[];
  filterGroups?: readonly TableFilterGroup[];
  showRefresh?: boolean;
  refreshing?: boolean;
  groupBy?: TableGroupBySelection;
  onAction: (action: TableScreenChromeAction) => void;
}) {
  return (
    <div className="flex shrink-0 items-center gap-1">
      {groupBy && groupBy.options.length > 0 && <SettingsButton groupBy={groupBy} onAction={onAction} />}
      {filterGroups && filterGroups.length > 0 && <FilterButton groups={filterGroups} onAction={onAction} />}
      {showRefresh && (
        <Button
          variant="outline"
          size="icon-sm"
          aria-label="Refresh"
          onClick={() => onAction({ type: TABLE_SCREEN_ACTION.REFRESH, payload: {} })}
          disabled={refreshing}
        >
          {refreshing ? <Spinner className="size-3" /> : <RotateCw className="size-3.5" />}
        </Button>
      )}
      {actions?.map(action => (
        <ToolbarActionButton key={action.id} action={action} onAction={onAction} />
      ))}
    </div>
  );
}
