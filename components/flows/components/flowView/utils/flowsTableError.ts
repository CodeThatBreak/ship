import type { TableScreenError } from '@/components/shared/tableScreen/types';
import { FLOWS_VIEW_ERROR_TEXT } from '../constants/error';

/** The list error wins over the (secondary) worktree-details error. */
export function flowsTableError(input: {
  listError: string | null;
  worktreeError: string | null;
  onRetryFlows: () => void;
  onRetryWorktrees: () => void;
}): TableScreenError | undefined {
  if (input.listError) {
    return { title: FLOWS_VIEW_ERROR_TEXT.LIST_TITLE, message: input.listError, onRetry: input.onRetryFlows };
  }
  if (input.worktreeError) {
    return {
      title: FLOWS_VIEW_ERROR_TEXT.WORKTREE_TITLE,
      message: input.worktreeError,
      onRetry: input.onRetryWorktrees,
    };
  }
  return undefined;
}
