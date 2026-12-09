'use client';
import { useCallback, useState } from 'react';
import { FLOW_ACTION } from '@/constants/flow';
import { queryKeys } from '@/constants/queryKeys';
import { useMutation } from '@/hooks/api/useMutation';
import { errorMessageOf } from '@/hooks/api/helpers/apiHelpers';
import type { FlowSummary } from '@/types/flows';

/**
 * Finish-flow state for the flows list: the flow awaiting confirmation and
 * the finish mutation (POST the flow-level `finish` action). The route 409s
 * when a node is still running — the server's `error` message surfaces in
 * the dialog. Success clears the pending flow and invalidates the list.
 */
export function useFinishFlow() {
  const [pendingFlow, setPendingFlow] = useState<FlowSummary | null>(null);

  const finishFlow = useMutation<FlowSummary, unknown>({
    method: 'POST',
    url: flow => `/api/flows/${flow.id}/action`,
    body: () => ({ action: FLOW_ACTION.FINISH }),
    invalidates: () => [queryKeys.flows.list],
    onSuccess: () => setPendingFlow(null),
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
  if (pendingFlow) errorMessage = errorMessageOf(finishFlow.error);

  const busy = pendingFlow !== null && finishFlow.isPending && finishFlow.variables?.id === pendingFlow.id;

  return { pendingFlow, busy, errorMessage, isPending: finishFlow.isPending, requestFinish, confirm, close };
}
