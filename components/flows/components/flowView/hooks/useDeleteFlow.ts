'use client';
import { queryKeys } from '@/constants/queryKeys';
import type { FlowSummary } from '@/types/flows';
import { useFlowConfirmMutation } from './useFlowConfirmMutation';

/**
 * Delete-flow state for the flows list: the destructive mutation (remove flow
 * + children + worktree) over the shared pending-confirm state. Success
 * clears the pending flow and invalidates the list query.
 */
export function useDeleteFlow() {
  const { request, ...confirmState } = useFlowConfirmMutation<void>({
    method: 'DELETE',
    url: (flow: FlowSummary) => `/api/flows/${flow.id}`,
    invalidates: () => [queryKeys.flows.list],
  });

  return { ...confirmState, requestDelete: request };
}
