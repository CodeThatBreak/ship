'use client';
import { ArrowUpRight, Flag, Trash2 } from 'lucide-react';
import { DataTableActionsCell } from '@/components/shared/dataTable/DataTableActionsCell';
import type { DataTableAction } from '@/components/shared/dataTable/types';
import { IdCell } from '@/components/shared/tableScreen/cells/IdCell';
import { SummaryCell } from '@/components/shared/tableScreen/cells/SummaryCell';
import type { TableScreenColumn } from '@/components/shared/tableScreen/types';
import { FLOW_STATUS } from '@/constants/flow';
import type { FlowSummary, WorktreeStatus } from '@/types/flows';
import { BranchCell } from '../components/cellRenderers/BranchCell';
import { ModeBadge } from '../components/cellRenderers/ModeBadge';
import { MrBadge } from '../components/cellRenderers/MrBadge';
import { StatusBadge } from '../components/cellRenderers/StatusBadge';
import { TemplateBadge } from '../components/cellRenderers/TemplateBadge';
import { FLOWS_VIEW_ACTION } from '../constants/action';
import type { FlowsViewAction } from '../types/action';

/**
 * Row actions for one flow row — the actions cell renders the first action
 * as an upfront button and any further ones in a ⋯ menu (finish collapses
 * there for active rows, delete too — destructive). Every intent dispatches
 * through the shared `onAction`; "Mark finished" is offered only for active
 * flows (finished rows are already terminal).
 */
function flowRowActions(
  f: FlowSummary,
  onAction: (action: FlowsViewAction) => void,
  disabled: { deleteDisabled: boolean; finishDisabled: boolean }
): DataTableAction<FlowSummary>[] {
  const actions: DataTableAction<FlowSummary>[] = [
    {
      label: 'Open',
      icon: <ArrowUpRight size={13} />,
      onSelect: () => onAction({ type: FLOWS_VIEW_ACTION.OPEN, payload: { flow: f } }),
    },
  ];
  if (f.status === FLOW_STATUS.ACTIVE) {
    actions.push({
      label: 'Mark finished',
      icon: <Flag size={13} />,
      title: 'Close the flow (done or failed) — its local worktree is removed',
      disabled: disabled.finishDisabled,
      onSelect: () => onAction({ type: FLOWS_VIEW_ACTION.REQUEST_FINISH, payload: { flow: f } }),
    });
  }
  actions.push({
    label: 'Delete',
    icon: <Trash2 size={13} />,
    title: 'Delete the whole flow (nodes, runs, comments and local worktree)',
    destructive: true,
    disabled: disabled.deleteDisabled,
    onSelect: () => onAction({ type: FLOWS_VIEW_ACTION.REQUEST_DELETE, payload: { flow: f } }),
  });
  return actions;
}

/**
 * Column contract for the flows table: ID (ticket) | Description | Template |
 * Status | Mode | Branch | MR | actions. Standard cells (id, summary) come
 * from the shared table-screen cells; flow-specific renderers live in
 * `../components/cellRenderers`. Branch identity comes from the flow row; polled worktree
 * status only enriches it with live git metrics. Row actions render through
 * the shared actions cell (the first action upfront, the rest in the ⋯ menu).
 * All intents dispatch through the screen's single `onAction`.
 */
export function flowColumns(
  worktrees: Record<string, WorktreeStatus>,
  onAction: (action: FlowsViewAction) => void,
  disabled: { deleteDisabled: boolean; finishDisabled: boolean }
): TableScreenColumn<FlowSummary>[] {
  return [
    {
      id: 'id',
      header: 'ID',
      skeletonClassName: 'w-20',
      cellRenderer: ({ row: f }) => <IdCell value={f.taskKey} />,
    },
    {
      id: 'description',
      header: 'Description',
      width: 560,
      skeletonClassName: 'w-64',
      cellRenderer: ({ row: f }) => <SummaryCell value={f.taskSummary} />,
    },
    {
      id: 'template',
      header: 'Template',
      skeletonClassName: 'w-32',
      cellRenderer: ({ row: f }) => <TemplateBadge name={f.templateName} />,
    },
    {
      id: 'status',
      header: 'Status',
      skeletonClassName: 'w-20',
      cellRenderer: ({ row: f }) => <StatusBadge status={f.status} />,
    },
    {
      id: 'mode',
      header: 'Mode',
      skeletonClassName: 'w-20',
      cellRenderer: ({ row: f }) => <ModeBadge mode={f.executionMode} />,
    },
    {
      id: 'worktree',
      header: 'Branch',
      skeletonClassName: 'w-32',
      cellRenderer: ({ row: f }) => (
        <BranchCell executionMode={f.executionMode} worktreeBranch={f.worktreeBranch} status={worktrees[f.id]} />
      ),
    },
    {
      id: 'mr',
      header: 'MR',
      skeletonClassName: 'w-24',
      cellRenderer: ({ row: f }) => <MrBadge mrUrl={f.mrUrl} mrIid={f.mrIid} />,
    },
    {
      id: 'actions',
      header: <span className="sr-only">Actions</span>,
      headerClassName: 'w-px',
      cellClassName: 'text-right',
      skeletonClassName: 'w-8',
      cellRenderer: ({ row: f }) => (
        <DataTableActionsCell row={f} actions={flowRowActions(f, onAction, disabled)} primaryIconOnly />
      ),
    },
  ];
}
