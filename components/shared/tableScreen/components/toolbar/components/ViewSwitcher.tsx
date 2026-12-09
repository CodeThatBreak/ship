'use client';

import { ControlledTabs } from '@/components/shared/ControlledTabs';
import { TABLE_SCREEN_ACTION } from '../../../constants/action';
import type { TableScreenChromeAction } from '../../../types/action';
import type { TableViewOption } from '../types/toolbar';

/** The table's switchable views rendered through the shared tabs wrapper.
 *  Switching dispatches `VIEW_CHANGED` through `onAction`. */
export const ViewSwitcher = ({
  views,
  activeViewId,
  onAction,
}: {
  views: readonly TableViewOption[];
  activeViewId: string;
  onAction: (action: TableScreenChromeAction) => void;
}) => (
  <ControlledTabs
    ariaLabel="Table views"
    items={views.map(view => ({ value: view.id, label: view.label }))}
    value={activeViewId}
    onValueChange={viewId => onAction({ type: TABLE_SCREEN_ACTION.VIEW_CHANGED, payload: { viewId } })}
    className="min-w-0"
  />
);
