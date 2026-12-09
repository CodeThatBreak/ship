'use client';
import { queryKeys } from '@/constants/queryKeys';
import type { NodeRow } from '@/types/templates';
import { useTemplateConfirmMutation } from '../../../hooks/useTemplateConfirmMutation';

/**
 * Delete-node state for the catalog list: the destructive mutation (remove
 * the node-template row) over the shared pending-confirm state. The server
 * refuses rows still referenced by template nodes — that failure surfaces
 * in the confirm dialog. Success clears the pending node and invalidates
 * the list query.
 */
export function useDeleteNode() {
  const { request, ...confirmState } = useTemplateConfirmMutation<NodeRow, void>({
    method: 'DELETE',
    url: (node: NodeRow) => `/api/node-templates/${node.id}`,
    invalidates: () => [queryKeys.nodeTemplates],
  });

  return { ...confirmState, requestDelete: request };
}
