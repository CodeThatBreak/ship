'use client';
import { useCallback, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { FLOW_ACTION } from '@/constants/flow';
import { queryKeys } from '@/constants/queryKeys';
import { apiFetch } from '@/hooks/localApiToken';
import type { FlowSummary } from '@/types/flows';
import { throwIfFlowMutationFailed } from './flowMutationError';

/**
 * Finish-flow state for the flows list: the flow awaiting confirmation and
 * the finish mutation (POST the flow-level `finish` action). The route 409s
 * when a node is still running — the server's `error` message surfaces in
 * the dialog. Success clears the pending flow and invalidates the list.
 */
export function useFinishFlow() {
  const queryClient = useQueryClient();
  const [pendingFlow, setPendingFlow] = useState<FlowSummary | null>(null);

  const finishFlow = useMutation({
    mutationFn: async (flow: FlowSummary) => {
      const res = await apiFetch(`/api/flows/${flow.id}/action`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: FLOW_ACTION.FINISH }),
      });
      await throwIfFlowMutationFailed(res);
    },
    onSuccess: () => {
      setPendingFlow(null);
      void queryClient.invalidateQueries({ queryKey: queryKeys.flows.list });
    },
  });
  const { mutate, reset } = finishFlow;

  const requestFinish = useCallback((flow: FlowSummary) => {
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
  if (pendingFlow && finishFlow.error) errorMessage = finishFlow.error.message;

  const busy = pendingFlow !== null && finishFlow.isPending && finishFlow.variables?.id === pendingFlow.id;

  return { pendingFlow, busy, errorMessage, isPending: finishFlow.isPending, requestFinish, confirm, close };
}
