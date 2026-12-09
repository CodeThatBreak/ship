'use client';
import { FLOW_ACTION } from '@/constants/flow';
import { queryKeys } from '@/constants/queryKeys';
import type { FlowSummary } from '@/types/flows';
import { useFlowConfirmMutation } from './useFlowConfirmMutation';

/**
 * Finish-flow state for the flows list: the finish mutation (POST the
 * flow-level `finish` action) over the shared pending-confirm state. The
 * route 409s when a node is still running — the server's `error` message
 * surfaces in the dialog. Success clears the pending flow and invalidates
 * the list.
 */
export function useFinishFlow() {
  const { request, ...confirmState } = useFlowConfirmMutation<unknown>({
    method: 'POST',
    url: (flow: FlowSummary) => `/api/flows/${flow.id}/action`,
    body: () => ({ action: FLOW_ACTION.FINISH }),
    invalidates: () => [queryKeys.flows.list],
  });

  return { ...confirmState, requestFinish: request };
}
