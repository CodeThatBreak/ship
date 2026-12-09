'use client';
import { useCallback, useState } from 'react';
import { queryKeys } from '@/constants/queryKeys';
import { useMutation } from '@/hooks/api/useMutation';
import { errorMessageOf } from '@/hooks/api/helpers/apiHelpers';
import type { FlowSummary } from '@/types/flows';

/**
 * Delete-flow state for the flows list: the flow awaiting confirmation, the
 * destructive mutation (remove flow + children + worktree), and the dialog
 * props derived from them. `confirm` runs the mutation; success clears the
 * pending flow and invalidates the list and worktree-status queries.
 */
export function useDeleteFlow() {
  const [pendingFlow, setPendingFlow] = useState<FlowSummary | null>(null);

  const removeFlow = useMutation<FlowSummary, void>({
    method: 'DELETE',
    url: flow => `/api/flows/${flow.id}`,
    invalidates: () => [queryKeys.flows.list, queryKeys.flows.worktreeStatus],
    onSuccess: () => setPendingFlow(null),
  });
  const { mutate, reset } = removeFlow;

  const requestDelete = useCallback((flow: FlowSummary) => {
    setPendingFlow(flow);
  }, []);

  const confirm = useCallback(
    (flow: FlowSummary) => {
      mutate(flow);
    },
    [mutate]
  );

  const close = useCallback(() => {
    reset();
    setPendingFlow(null);
  }, [reset]);

  let errorMessage: string | null = null;
  if (pendingFlow) errorMessage = errorMessageOf(removeFlow.error);

  const busy = pendingFlow !== null && removeFlow.isPending && removeFlow.variables?.id === pendingFlow.id;

  return { pendingFlow, busy, errorMessage, isPending: removeFlow.isPending, requestDelete, confirm, close };
}
