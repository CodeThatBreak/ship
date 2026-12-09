'use client';
import { useCallback, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '@/constants/queryKeys';
import { apiFetch } from '@/hooks/localApiToken';
import type { FlowSummary } from '@/types/flows';
import { throwIfFlowMutationFailed } from './flowMutationError';

/**
 * Delete-flow state for the flows list: the flow awaiting confirmation, the
 * destructive mutation (remove flow + children + worktree), and the dialog
 * props derived from them. `confirm` runs the mutation; success clears the
 * pending flow and invalidates the list and worktree-status queries.
 */
export function useDeleteFlow() {
  const queryClient = useQueryClient();
  const [pendingFlow, setPendingFlow] = useState<FlowSummary | null>(null);

  const removeFlow = useMutation({
    mutationFn: async (flow: FlowSummary) => {
      const res = await apiFetch(`/api/flows/${flow.id}`, { method: 'DELETE' });
      await throwIfFlowMutationFailed(res);
    },
    onSuccess: () => {
      setPendingFlow(null);
      void queryClient.invalidateQueries({ queryKey: queryKeys.flows.list });
      void queryClient.invalidateQueries({ queryKey: queryKeys.flows.worktreeStatus });
    },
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
  if (pendingFlow && removeFlow.error) errorMessage = removeFlow.error.message;

  const busy =
    pendingFlow !== null && removeFlow.isPending && removeFlow.variables?.id === pendingFlow.id;

  return { pendingFlow, busy, errorMessage, isPending: removeFlow.isPending, requestDelete, confirm, close };
}
