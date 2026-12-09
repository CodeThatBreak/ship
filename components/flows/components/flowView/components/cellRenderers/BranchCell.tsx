'use client';
import type { WorktreeStatus } from '@/types/flows';
import { EmptyCell } from '@/components/shared/tableScreen/cells/EmptyCell';
import { EXECUTION_MODE_LOCAL } from '../../../../constants/execution';
import { WorktreeBadge } from './WorktreeBadge';

/**
 * Branch cell for local flows: the persisted branch always renders; the
 * polled worktree status only enriches it with live git metrics. Non-local
 * flows (and local flows with neither) render the empty cell.
 */
export const BranchCell = ({
  executionMode,
  worktreeBranch,
  status,
}: {
  executionMode?: string;
  worktreeBranch?: string | null;
  status?: WorktreeStatus;
}) => {
  if (executionMode !== EXECUTION_MODE_LOCAL) return <EmptyCell />;
  if (status?.registered) return <WorktreeBadge status={status} branch={worktreeBranch} />;
  if (worktreeBranch) return <WorktreeBadge branch={worktreeBranch} />;
  if (status) return <WorktreeBadge status={status} />;
  return <EmptyCell />;
};
