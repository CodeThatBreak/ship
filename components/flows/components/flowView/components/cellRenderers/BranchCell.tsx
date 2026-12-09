'use client';
import { GitBranch } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { RUN_MODE, type RunMode } from '@/constants/execution';
import { EmptyCell } from '@/components/shared/tableScreen/cells/EmptyCell';

/**
 * Branch cell for local flows: the persisted branch from the flow row.
 * Non-local flows (and local flows without a persisted branch) render the
 * empty cell.
 */
export const BranchCell = ({
  executionMode,
  worktreeBranch,
}: {
  executionMode?: RunMode;
  worktreeBranch?: string | null;
}) => {
  if (executionMode !== RUN_MODE.LOCAL) return <EmptyCell />;
  if (!worktreeBranch) return <EmptyCell />;

  return (
    <Badge
      variant="outline"
      title={worktreeBranch}
      className="max-w-[240px] gap-1 font-mono text-[11px] text-foreground tabular-nums"
    >
      <GitBranch size={11} className="text-muted-foreground" />
      <span className="truncate">{worktreeBranch}</span>
    </Badge>
  );
};
