'use client';
import { queryOptions } from '@tanstack/react-query';
import { queryKeys } from '@/constants/queryKeys';
import { useQuery } from '@/hooks/api/useQuery';
import { apiGet } from '@/hooks/api/utils/apiClient';
import { flowSummaries, type FlowSummary } from '@/types/flows';

/** Payload of GET /api/flows (loosely-typed engine rows). */
type FlowsPayload = { flows?: unknown[] };

/** Keep DB-backed flow/worktree metadata fresh while the list is open. */
const FLOW_LIST_POLL_MS = 5000;

/**
 * The workspace flow list. The page renders the first pageful server-side and
 * passes it as `initialData`, so the table paints with real rows; `staleTime`
 * is 0 so every remount still refetches (the original always-fetch behavior)
 * while showing the server row set underneath.
 *
 * Hand-written queryFn (not the useQuery input form) because normalization
 * and `initialData` live on the same axis: rows are normalized in the
 * queryFn, and `initialData` is already-normalized rows — a `select` would
 * re-run over them and lose the server paint.
 */
export function useFlowsQuery(initialData: FlowSummary[]) {
  return useQuery(
    queryOptions({
      queryKey: queryKeys.flows.list,
      queryFn: async ({ signal }) => {
        const payload = await apiGet<FlowsPayload>('/api/flows', { signal });
        return flowSummaries(payload.flows);
      },
      initialData,
      staleTime: 0,
      refetchInterval: FLOW_LIST_POLL_MS,
    })
  );
}
