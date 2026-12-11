'use client';

import { Layers } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import type { TableScreenChromeAction } from '../../../../types/action';
import type { TableGroupBySelection } from '../../types/toolbar';
import { GroupByPanel } from '../groupBy/GroupByPanel';

/**
 * The toolbar's group-by button (layers icon): opens the group-by editor
 * popover. When grouping is active, a count badge (same pattern as the
 * filter button's applied-count badge) shows how many levels are applied;
 * it's absolutely positioned, so the toolbar cluster never shifts. The
 * panel edits the ordered nesting levels and dispatches
 * `GROUP_BY_CHANGED` on every change.
 */
export function SettingsButton({
  groupBy,
  onAction,
}: {
  groupBy: TableGroupBySelection;
  onAction: (action: TableScreenChromeAction) => void;
}) {
  const appliedCount = groupBy.selectedIds.length;

  return (
    <Popover>
      <PopoverTrigger
        render={
          <Button variant="outline" size="icon-sm" aria-label="Group by" className="relative">
            <Layers className="size-3.5" />
            {appliedCount > 0 && (
              <span
                aria-hidden="true"
                className="absolute -top-0.5 -right-0.5 flex size-3.5 items-center justify-center rounded-full bg-primary text-[9px] font-semibold text-primary-foreground"
              >
                {appliedCount}
              </span>
            )}
          </Button>
        }
      />
      <PopoverContent align="end" sideOffset={6} className="w-[340px] gap-0 overflow-hidden rounded-2xl p-0">
        <GroupByPanel groupBy={groupBy} onAction={onAction} />
      </PopoverContent>
    </Popover>
  );
}
