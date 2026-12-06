'use client';
import type { ColumnDef } from '@tanstack/react-table';
import { Cloud, FlaskConical, FolderGit2, GitMerge } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import type { FlowSummary, WorktreeStatus } from '@/types/flows';
import { RUN_MODE } from '@/constants/execution';
import { EXECUTION_MODE_LOCAL } from '../constants/execution';
import { EMPTY_CELL } from '../flowStatus/emptyCell';
import { StatusBadge } from '../flowStatus/StatusBadge';
import { WorktreeBadge } from '../flowStatus/WorktreeBadge';
import { FlowStatusDot } from '../flowStatus/FlowStatusDot';

/**
 * Column definitions for the flows list. Branch identity comes from the flow
 * row; polled worktree status only enriches it with live git metrics.
 */
export function flowColumns(worktrees: Record<string, WorktreeStatus>): ColumnDef<FlowSummary>[] {
  return [
    {
      accessorKey: 'taskKey',
      header: 'Flow',
      cell: ({ row }) => {
        const f = row.original;
        return (
          <div className="flex items-center gap-2.5 min-w-[240px] max-w-[560px]">
            <FlowStatusDot status={f.status} />
            <span className="font-mono text-[12px] text-info shrink-0">{f.taskKey}</span>
            <span className="block truncate text-[13px] font-medium leading-tight">{f.taskSummary}</span>
          </div>
        );
      },
    },
    {
      accessorKey: 'status',
      header: 'Status',
      cell: ({ row }) => <StatusBadge status={row.original.status} />,
    },
    {
      id: 'mode',
      accessorFn: f => f.executionMode ?? '',
      header: 'Mode',
      cell: ({ row }) =>
        row.original.executionMode === EXECUTION_MODE_LOCAL ? (
          <Badge variant="outline">
            <FolderGit2 size={11} /> local
          </Badge>
        ) : row.original.executionMode === RUN_MODE.DRY_RUN ? (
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
      enableSorting: false,
      cell: ({ row }) => {
        const f = row.original;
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
      enableSorting: false,
      cell: ({ row }) =>
        row.original.mrUrl ? (
          <Badge className="bg-violet-500/10 text-violet-400">
            <GitMerge size={11} /> MR open
          </Badge>
        ) : (
          EMPTY_CELL
        ),
    },
  ];
}
