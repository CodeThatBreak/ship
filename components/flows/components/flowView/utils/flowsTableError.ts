import type { TableScreenError } from '@/components/shared/tableScreen/types';
import { FLOWS_VIEW_ERROR_TEXT } from '../constants/error';

/** The flows-table error for a failed list load, or undefined when loaded. */
export function flowsTableError(input: {
  listError: string | null;
  onRetryFlows: () => void;
}): TableScreenError | undefined {
  if (!input.listError) return undefined;
  return { title: FLOWS_VIEW_ERROR_TEXT.LIST_TITLE, message: input.listError, onRetry: input.onRetryFlows };
}
