'use client';
import { useCallback, useState } from 'react';
import { useMutation } from '@/hooks/api/useMutation';
import { errorMessageOf } from '@/hooks/api/helpers/apiHelpers';
import type { ApiMutationOptions } from '@/hooks/api/types/apiTypes';
import type { FlowSummary } from '@/types/flows';

/**
 * Pending-confirm state shared by the delete/finish flows: the flow awaiting
 * confirmation, one mutation keyed by that flow, and the dialog props derived
 * from them (`busy`/`errorMessage` scoped to the pending flow's variables, so
 * a stale failure never shows for a different flow). Success clears the
 * pending flow; `request` resets any previous mutation state first.
 */
export function useFlowConfirmMutation<TData>(opts: Omit<ApiMutationOptions<FlowSummary, TData>, 'onSuccess'>) {
  const [pendingFlow, setPendingFlow] = useState<FlowSummary | null>(null);

  const mutation = useMutation<FlowSummary, TData>({
    ...opts,
    onSuccess: () => setPendingFlow(null),
  });
  const { mutate, reset } = mutation;

  const request = useCallback(
    (flow: FlowSummary) => {
      reset();
      setPendingFlow(flow);
    },
    [reset]
  );

  const confirm = useCallback((flow: FlowSummary) => mutate(flow), [mutate]);

  const close = useCallback(() => {
    reset();
    setPendingFlow(null);
  }, [reset]);

  const forPendingFlow = pendingFlow !== null && mutation.variables?.id === pendingFlow.id;

  return {
    pendingFlow,
    busy: forPendingFlow && mutation.isPending,
    errorMessage: forPendingFlow ? errorMessageOf(mutation.error) : null,
    isPending: mutation.isPending,
    request,
    confirm,
    close,
  };
}
