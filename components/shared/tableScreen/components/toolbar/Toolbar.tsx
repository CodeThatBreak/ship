import { ViewSwitcher } from './components/ViewSwitcher';
import { ToolbarActions } from './components/ToolbarActions';
import { FilterChips } from './components/filter/FilterChips';
import type { TableScreenToolbarProps } from './types/toolbar';

/**
 * The table screen's separator row under the header: switchable views (plus
 * optional meta text) on the left; caller actions, filter and refresh on the
 * right. Applied filters render as chips on the line below. Every
 * interaction dispatches through `onAction`.
 */
export function Toolbar({
  viewSwitcher,
  meta,
  filterGroups,
  showClearFilters,
  actions,
  showRefresh,
  refreshing,
  groupBy,
  onAction,
}: TableScreenToolbarProps) {
  return (
    <div className="border-b border-border">
      <div className="flex min-h-12 flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-2">
        <div className="flex min-w-0 items-center gap-3 overflow-x-auto overflow-y-hidden">
          {viewSwitcher && (
            <ViewSwitcher views={viewSwitcher.views} activeViewId={viewSwitcher.activeViewId} onAction={onAction} />
          )}
          <div className="shrink-0 whitespace-nowrap">{meta}</div>
        </div>
        <ToolbarActions
          actions={actions}
          filterGroups={filterGroups}
          showRefresh={showRefresh}
          refreshing={refreshing}
          groupBy={groupBy}
          onAction={onAction}
        />
      </div>
      <FilterChips groups={filterGroups} showClearFilters={showClearFilters} onAction={onAction} />
    </div>
  );
}
