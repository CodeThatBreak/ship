'use client';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { IdCell } from '@/components/shared/tableScreen/cells/IdCell';

/** Expand/collapse control for a parent ticket. Owns its click handler so the
 *  table never creates callbacks per row (§2.5). */
const TaskTreeToggle = ({
  taskKey,
  collapsed,
  onToggle,
}: {
  taskKey: string;
  collapsed: boolean;
  onToggle: (key: string) => void;
}) => (
  <button
    type="button"
    aria-label={`${collapsed ? 'Expand' : 'Collapse'} ${taskKey}`}
    aria-expanded={!collapsed}
    onClick={() => onToggle(taskKey)}
    className="flex size-4 shrink-0 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-foreground/10 hover:text-foreground"
  >
    {collapsed ? <ChevronRight size={12} /> : <ChevronDown size={12} />}
  </button>
);

/** The task key cell: tree indent + expand/collapse for parents, then the
 *  key as a link to the provider. Toggling dispatches through props (the
 *  columns wire it to the screen's `onAction`). */
export const TaskIdCell = ({
  taskKey,
  externalUrl,
  depth,
  hasChildren,
  collapsed,
  onToggle,
}: {
  taskKey: string;
  externalUrl: string;
  depth: number;
  hasChildren: boolean;
  collapsed: boolean;
  onToggle: (key: string) => void;
}) => (
  <div className="flex items-center gap-1" style={{ paddingLeft: depth * 16 }}>
    {hasChildren ? (
      <TaskTreeToggle taskKey={taskKey} collapsed={collapsed} onToggle={onToggle} />
    ) : (
      <span aria-hidden="true" className="size-4 shrink-0" />
    )}
    <IdCell value={taskKey} href={externalUrl} />
  </div>
);
