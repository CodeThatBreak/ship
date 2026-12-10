'use client';
import { SummaryCell } from '@/components/shared/tableScreen/cells/SummaryCell';
import type { TableScreenColumn } from '@/components/shared/tableScreen/types';
import { PriorityBadge } from '@/components/shared/task/components/priority/components/PriorityBadge';
import { TaskTypeBadge } from '@/components/shared/task/components/type/components/TaskTypeBadge';
import { StatusBadge } from '@/components/shared/task/components/status/components/StatusBadge';
import { TaskIdCell } from '../components/cellRenderers/TaskIdCell';
import { BuildTaskButton } from '../components/cellRenderers/BuildTaskButton';
import { TASK_UI_ACTION } from '../constants/action';
import type { TaskUiAction } from '../types/action';
import type { TaskTableRow } from '../types';

/**
 * Column contract for the tasks table: ID (ticket, tree-indented) |
 * Summary | Type | Status | Priority | actions (start build). The type,
 * status and priority pills render in their unfilled variant here (glyph +
 * label only); filled pills appear in the build summary and mapping preview. Standard
 * cells (summary) come from the shared table-screen cells; the type, status
 * and priority pills come from the shared task badges
 * (`components/shared/task/components/*`), and the remaining task-specific
 * renderers live in `../components/cellRenderers`. All intents dispatch
 * through the screen's single `onAction`.
 *
 * Every column carries an explicit `width`: the shared table uses auto
 * layout, which sizes columns from their widest visible cell — collapsing
 * every group unmounts the data rows (group headers span all columns), so
 * width-less columns would shrink to their header labels and jump when
 * re-expanded. The widths are preferred widths in auto layout, so a wider
 * verbatim badge can still expand its column, but typical content fits.
 */
export function taskColumns(
  onAction: (action: TaskUiAction) => void,
  collapsedKeys: ReadonlySet<string>
): readonly TableScreenColumn<TaskTableRow>[] {
  const onToggleParent = (key: string) => onAction({ type: TASK_UI_ACTION.PARENT_TOGGLED, payload: { key } });
  const onBuild = (task: TaskTableRow['task']) => onAction({ type: TASK_UI_ACTION.BUILD_OPENED, payload: { task } });
  return [
    {
      id: 'id',
      header: 'ID',
      width: 168,
      skeletonClassName: 'w-20',
      cellRenderer: ({ row: { task, depth, hasChildren } }) => (
        <TaskIdCell
          taskKey={task.key}
          externalUrl={task.externalUrl}
          depth={depth}
          hasChildren={hasChildren}
          collapsed={collapsedKeys.has(task.key)}
          onToggle={onToggleParent}
        />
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
      width: 152,
      skeletonClassName: 'w-20',
      cellRenderer: ({ row: { task } }) => (
        <TaskTypeBadge issueType={task.issueType} canonicalIssueType={task.canonicalIssueType} />
      ),
    },
    {
      id: 'status',
      header: 'Status',
      width: 176,
      skeletonClassName: 'w-20',
      cellRenderer: ({ row: { task } }) => <StatusBadge status={task.status} canonicalStatus={task.canonicalStatus} />,
    },
    {
      id: 'priority',
      header: 'Priority',
      width: 168,
      skeletonClassName: 'w-20',
      cellRenderer: ({ row: { task } }) => (
        <PriorityBadge priority={task.priority} canonicalPriority={task.canonicalPriority} />
      ),
    },
    {
      id: 'actions',
      header: <span className="sr-only">Actions</span>,
      width: 64,
      cellClassName: 'text-right',
      skeletonClassName: 'w-8',
      cellRenderer: ({ row: { task } }) => <BuildTaskButton task={task} onBuild={onBuild} />,
    },
  ];
}
