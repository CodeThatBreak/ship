'use client';
import { useCallback, useMemo } from 'react';
import { FLOW_STATUS } from '@/constants/flow';
import type { FlowSummary } from '@/types/flows';
import { useFlowsQuery } from '../../../hooks/useFlowsQuery';

const EMPTY_FLOWS: FlowSummary[] = [];

/**
 * Data layer for the flows screen: fetches the rows (server-rendered initial
 * data, then polled), partitions rows by status, and exposes refetch intents.
 * No view state, mutations, or navigation — that's `useFlowViewState`, which
 * consumes this hook's result.
 */
export function useFlowsViewQuery(initialFlows: FlowSummary[]) {
  const flows = useFlowsQuery(initialFlows);

  const data = flows.data ?? EMPTY_FLOWS;
  const { active, finished } = useMemo(
    () =>
      data.reduce<{ active: FlowSummary[]; finished: FlowSummary[] }>(
        (acc, f) => {
          if (f.status === FLOW_STATUS.ACTIVE) acc.active.push(f);
          else acc.finished.push(f);
          return acc;
        },
        { active: [], finished: [] }
      ),
    [data]
  );

  const { refetch } = flows;

  const retryFlows = useCallback(() => {
    void refetch();
  }, [refetch]);

  return {
    data,
    active,
    finished,
    listError: flows.error?.message ?? null,
    loading: flows.isPending,
    refreshing: flows.isFetching,
    retryFlows,
    refreshAll: retryFlows,
  };
}
