import type { TableScreenError } from '@/components/shared/tableScreen/types';
import { TASKS_VIEW_ERROR_TEXT } from '../constants/error';

/** The tasks-table error for the live feed: a stale reply (previous list
 *  still shown), a failed query, or a failed forced refresh — whichever
 *  surfaced last wins, in that precedence. Retryable: the toast's Retry
 *  dispatches `RETRY` through the screen's `onAction`, which force-refreshes. */
export function tasksTableError({
  staleError,
  refreshError,
  queryError,
}: {
  staleError: string | null;
  refreshError: string | null;
  queryError: string | null;
}): TableScreenError | undefined {
  const feedError = staleError ?? refreshError ?? queryError;
  if (!feedError) return undefined;
  return {
    title: staleError ? TASKS_VIEW_ERROR_TEXT.STALE_TITLE : TASKS_VIEW_ERROR_TEXT.LIST_TITLE,
    message: feedError,
    retryable: true,
  };
}
