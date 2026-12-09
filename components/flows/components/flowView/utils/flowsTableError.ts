import type { TableScreenError } from '@/components/shared/tableScreen/types';
import { FLOWS_VIEW_ERROR_TEXT } from '../constants/error';

/** The flows-table error for a failed list load, or undefined when loaded.
 *  Retryable: the toast's Retry dispatches `RETRY` through the screen's
 *  `onAction`, which refetches. */
export function flowsTableError({ listError }: { listError: string | null }): TableScreenError | undefined {
  if (!listError) return undefined;
  return { title: FLOWS_VIEW_ERROR_TEXT.LIST_TITLE, message: listError, retryable: true };
}
