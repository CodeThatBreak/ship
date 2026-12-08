'use client';
import { ChevronDown, ChevronRight, CornerDownRight } from 'lucide-react';
import type { TableScreenColumn } from '@/components/shared/tableScreen/types';
import type { LiveTask } from '@/types/tasks';
import { PriorityBadge } from '../PriorityBadge';
import { StatusBadge } from '../StatusBadge';
import { TypeBadge } from '../TypeBadge';
import { BuildTaskButton } from './BuildTaskButton';
import type { TaskTableRow } from '../types/taskRow';

const TaskId = ({ task }: { task: LiveTask }) =>
  task.externalUrl ? (
    <a
      href={task.externalUrl}
      target="_blank"
      rel="noopener noreferrer"
      className="font-mono text-[12px] text-muted-foreground transition-colors hover:text-foreground"
    >
      {task.key}
    </a>
  ) : (
    <span className="font-mono text-[12px] text-muted-foreground">{task.key}</span>
  );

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
      cell: ({ task, depth, hasChildren }) => (
        <div className="flex items-center gap-1" style={{ paddingLeft: depth * 16 }}>
          {hasChildren ? (
            <TaskTreeToggle taskKey={task.key} collapsed={collapsedKeys.has(task.key)} onToggle={onToggleParent} />
          ) : (
            <span aria-hidden="true" className="size-4 shrink-0" />
          )}
          <TaskId task={task} />
        </div>
      ),
    },
    {
      id: 'summary',
      header: 'Summary',
      skeletonClassName: 'w-64',
      cell: ({ task, depth }) => (
        <div className="min-w-0 max-w-[560px]">
          <span className="block truncate text-[13px] leading-tight font-medium">{task.summary}</span>
        </div>
      ),
    },
    {
      id: 'type',
      header: 'Type',
      skeletonClassName: 'w-20',
      cell: ({ task }) => <TypeBadge issueType={task.issueType} />,
    },
    {
      id: 'status',
      header: 'Status',
      skeletonClassName: 'w-20',
      cell: ({ task }) => <StatusBadge status={task.status} />,
    },
    {
      id: 'priority',
      header: 'Priority',
      skeletonClassName: 'w-20',
      cell: ({ task }) => <PriorityBadge priority={task.priority} />,
    },
    {
      id: 'actions',
      header: <span className="sr-only">Actions</span>,
      headerClassName: 'w-px',
      cellClassName: 'text-right',
      skeletonClassName: 'w-14',
      cell: ({ task }) => <BuildTaskButton task={task} onBuild={onBuild} />,
    },
  ];
}
