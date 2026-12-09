import type { TableScreenError } from '@/components/shared/tableScreen/types';
import { TEMPLATE_NODES_CATALOG_ERROR_TEXT } from '../constants/error';

/** The node-catalog-table error for a failed list load, or undefined when
 *  loaded. Retryable: the toast's Retry dispatches `RETRY` through the
 *  screen's `onAction`, which refetches. */
export function nodesTableError({ listError }: { listError: string | null }): TableScreenError | undefined {
  if (!listError) return undefined;
  return {
    title: TEMPLATE_NODES_CATALOG_ERROR_TEXT.LIST_TITLE,
    message: `Failed to load template nodes: ${listError}. Showing possibly stale rows.`,
    retryable: true,
  };
}
