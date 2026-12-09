'use client';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { IdCell } from '@/components/shared/tableScreen/cells/IdCell';
import { SummaryCell } from '@/components/shared/tableScreen/cells/SummaryCell';
import type { TableScreenColumn } from '@/components/shared/tableScreen/types';
import type { LiveTask } from '@/types/tasks';
import { PriorityBadge } from '../PriorityBadge';
import { StatusBadge } from '../StatusBadge';
import { TypeBadge } from '../TypeBadge';
import { BuildTaskButton } from './BuildTaskButton';
import type { TaskTableRow } from '../types/taskRow';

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

/** Column contract for the tasks table. Built per container so the build and
 *  tree handlers stay stable across renders. */
export function buildTaskColumns({
  onBuild,
  onToggleParent,
  collapsedKeys,
}: {
  onBuild: (task: LiveTask) => void;
  onToggleParent: (key: string) => void;
  collapsedKeys: ReadonlySet<string>;
}): readonly TableScreenColumn<TaskTableRow>[] {
  return [
    {
      id: 'id',
      header: 'ID',
      skeletonClassName: 'w-20',
      cellRenderer: ({ row: { task, depth, hasChildren } }) => (
        <div className="flex items-center gap-1" style={{ paddingLeft: depth * 16 }}>
          {hasChildren ? (
            <TaskTreeToggle taskKey={task.key} collapsed={collapsedKeys.has(task.key)} onToggle={onToggleParent} />
          ) : (
            <span aria-hidden="true" className="size-4 shrink-0" />
          )}
          <IdCell value={task.key} href={task.externalUrl} />
        </div>
      ),
    },
    {
      id: 'summary',
      header: 'Summary',
      skeletonClassName: 'w-64',
      width: 560,
      cellRenderer: ({ row: { task } }) => <SummaryCell value={task.summary} />,
    },
    {
      id: 'type',
      header: 'Type',
      skeletonClassName: 'w-20',
      cellRenderer: ({ row: { task } }) => <TypeBadge issueType={task.issueType} />,
    },
    {
      id: 'status',
      header: 'Status',
      skeletonClassName: 'w-20',
      cellRenderer: ({ row: { task } }) => <StatusBadge status={task.status} />,
    },
    {
      id: 'priority',
      header: 'Priority',
      skeletonClassName: 'w-20',
      cellRenderer: ({ row: { task } }) => <PriorityBadge priority={task.priority} />,
    },
    {
      id: 'actions',
      header: <span className="sr-only">Actions</span>,
      headerClassName: 'w-px',
      cellClassName: 'text-right',
      skeletonClassName: 'w-8',
      cellRenderer: ({ row: { task } }) => <BuildTaskButton task={task} onBuild={onBuild} />,
    },
  ];
}
