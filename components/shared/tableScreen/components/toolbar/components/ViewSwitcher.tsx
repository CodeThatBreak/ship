'use client';

import { ControlledTabs } from '@/components/shared/ControlledTabs';
import type { TableViewOption } from '../types/toolbar';

/** The table's switchable views rendered through the shared tabs wrapper. */
export const ViewSwitcher = ({
  views,
  activeViewId,
  onViewChange,
}: {
  views: readonly TableViewOption[];
  activeViewId: string;
  onViewChange: (viewId: string) => void;
}) => (
  <ControlledTabs
    ariaLabel="Table views"
    items={views.map(view => ({ value: view.id, label: view.label }))}
    value={activeViewId}
    onValueChange={onViewChange}
    className="min-w-0"
  />
);