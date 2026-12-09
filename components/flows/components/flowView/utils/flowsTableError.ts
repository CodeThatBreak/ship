import type { TableScreenError } from '@/components/shared/tableScreen/types';
import { FLOWS_VIEW_ERROR_TEXT } from '../constants/error';

/** The flows-table error for a failed list load, or undefined when loaded.
 *  Retryable: the toast's Retry dispatches `RETRY` through the screen's
 *  `onAction`, which refetches. */
export function flowsTableError(input: { listError: string | null }): TableScreenError | undefined {
  if (!input.listError) return undefined;
  return { title: FLOWS_VIEW_ERROR_TEXT.LIST_TITLE, message: input.listError, retryable: true };
}
