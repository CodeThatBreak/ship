'use client';
import { Cloud, FlaskConical, FolderGit2, GitMerge } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { DataTableActionsCell } from '@/components/shared/dataTable/DataTableActionsCell';
import type { DataTableAction } from '@/components/shared/dataTable/types';
import type { TableScreenColumn } from '@/components/shared/tableScreen/types';
import type { FlowSummary, WorktreeStatus } from '@/types/flows';
import { RUN_MODE } from '@/constants/execution';
import { EXECUTION_MODE_LOCAL } from '../constants/execution';
import { EMPTY_CELL } from '../flowStatus/emptyCell';
import { StatusBadge } from '../flowStatus/StatusBadge';
import { WorktreeBadge } from '../flowStatus/WorktreeBadge';
import { FlowStatusDot } from '../flowStatus/FlowStatusDot';

/**
 * Column contract for the flows table. Branch identity comes from the flow
 * row; polled worktree status only enriches it with live git metrics. Row
 * actions render through the shared actions cell (the first action upfront,
 * the rest in the ⋯ menu).
 */
export function flowColumns(
  worktrees: Record<string, WorktreeStatus>,
  getActions: (flow: FlowSummary) => DataTableAction<FlowSummary>[]
): TableScreenColumn<FlowSummary>[] {
  return [
    {
      id: 'flow',
      header: 'Flow',
      skeletonClassName: 'w-64',
      cell: f => (
        <div className="flex items-center gap-2.5 min-w-[240px] max-w-[560px]">
          <FlowStatusDot status={f.status} />
          <span className="font-mono text-[12px] text-info shrink-0">{f.taskKey}</span>
          <span className="block truncate text-[13px] font-medium leading-tight">{f.taskSummary}</span>
        </div>
      ),
    },
    {
      id: 'status',
      header: 'Status',
      skeletonClassName: 'w-20',
      cell: f => <StatusBadge status={f.status} />,
    },
    {
      id: 'mode',
      header: 'Mode',
      skeletonClassName: 'w-20',
      cell: f =>
        f.executionMode === EXECUTION_MODE_LOCAL ? (
          <Badge variant="outline">
            <FolderGit2 size={11} /> local
          </Badge>
        ) : f.executionMode === RUN_MODE.DRY_RUN ? (
          <Badge variant="outline">
            <FlaskConical size={11} /> dry-run
          </Badge>
        ) : (
          <Badge variant="outline">
            <Cloud size={11} /> cloud
          </Badge>
        ),
    },
    {
      id: 'worktree',
      header: 'Branch',
      skeletonClassName: 'w-32',
      cell: f => {
        if (f.executionMode !== EXECUTION_MODE_LOCAL) return EMPTY_CELL;
        const wt = worktrees[f.id];
        if (wt?.registered) return <WorktreeBadge status={wt} branch={f.worktreeBranch} />;
        if (f.worktreeBranch) return <WorktreeBadge branch={f.worktreeBranch} />;
        if (wt) return <WorktreeBadge status={wt} />;
        return EMPTY_CELL;
      },
    },
    {
      id: 'mr',
      header: 'MR',
      skeletonClassName: 'w-20',
      cell: f =>
        f.mrUrl ? (
          <Badge className="bg-violet-500/10 text-violet-400">
            <GitMerge size={11} /> MR open
          </Badge>
        ) : (
          EMPTY_CELL
        ),
    },
    {
      id: 'actions',
      header: <span className="sr-only">Actions</span>,
      headerClassName: 'w-px',
      cellClassName: 'text-right',
      skeletonClassName: 'w-8',
      cell: f => <DataTableActionsCell row={f} actions={getActions(f)} primaryIconOnly />,
    },
  ];
}
