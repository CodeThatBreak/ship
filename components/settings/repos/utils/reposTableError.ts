import type { TableScreenError } from '@/components/shared/tableScreen/types';
import { REPOSITORIES_ERROR_TEXT } from '../constants/error';

/** The repositories-table error: a failed list load (possibly stale rows still
 *  shown, retryable) and/or a failed save/remove action. Retryable only for
 *  the list failure: the toast's Retry dispatches `RETRY` through the
 *  screen's `onAction`, which refetches. */
export function reposTableError({
  listError,
  actionError,
}: {
  listError: string | null;
  actionError: string | null;
}): TableScreenError | undefined {
  if (!listError && !actionError) return undefined;
  const loadMessage = listError ? `Failed to load repositories: ${listError}. Showing possibly stale rows.` : null;
  const message = [loadMessage, actionError].filter(Boolean).join(' ');
  if (listError) return { title: REPOSITORIES_ERROR_TEXT.LIST_TITLE, message, retryable: true };
  return { title: REPOSITORIES_ERROR_TEXT.ACTION_TITLE, message, retryable: false };
}
