import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import type { TableViewOption } from '../types/toolbar';

/** The table's switchable views as Tabs triggers. */
export function ViewSwitcher({
  views,
  activeViewId,
  onViewChange,
}: {
  views: readonly TableViewOption[];
  activeViewId: string;
  onViewChange: (viewId: string) => void;
}) {
  return (
    <Tabs value={activeViewId} onValueChange={onViewChange} className="min-w-0">
      <TabsList aria-label="Table views">
        {views.map(view => (
          <TabsTrigger key={view.id} value={view.id}>
            {view.label}
          </TabsTrigger>
        ))}
      </TabsList>
    </Tabs>
  );
}
