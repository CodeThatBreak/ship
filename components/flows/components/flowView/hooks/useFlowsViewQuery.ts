'use client';
import { useCallback, useMemo } from 'react';
import { FLOW_STATUS } from '@/constants/flow';
import type { FlowSummary, WorktreeStatus } from '@/types/flows';
import { EXECUTION_MODE_LOCAL } from '../../../constants/execution';
import { useFlowsQuery } from '../../../hooks/useFlowsQuery';
import { useWorktreeStatus } from '../../../hooks/useWorktreeStatus';

const EMPTY_FLOWS: FlowSummary[] = [];
const EMPTY_WORKTREES: Record<string, WorktreeStatus> = {};

/**
 * Data layer for the flows screen: fetches the rows (server-rendered initial
 * data, then polled) and the slower worktree-status scan (branch identity is
 * persisted on the flow row — this only adds live dirty/ahead/behind
 * metrics and never controls branch visibility), partitions rows by status,
 * and exposes refetch intents. No view state, mutations, or navigation —
 * that's `useFlowViewState`, which consumes this hook's result.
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

  const hasLocal = data.some(f => f.executionMode === EXECUTION_MODE_LOCAL);
  const worktrees = useWorktreeStatus(hasLocal);

  const { refetch: refetchFlows } = flows;
  const { refetch: refetchWorktrees } = worktrees;

  const retryFlows = useCallback(() => {
    void refetchFlows();
  }, [refetchFlows]);

  const retryWorktrees = useCallback(() => {
    void refetchWorktrees();
  }, [refetchWorktrees]);

  const refreshAll = useCallback(() => {
    void refetchFlows();
    if (!hasLocal) return;
    void refetchWorktrees();
  }, [refetchFlows, refetchWorktrees, hasLocal]);

  return {
    data,
    active,
    finished,
    worktreeStatuses: worktrees.data ?? EMPTY_WORKTREES,
    listError: flows.error?.message ?? null,
    worktreeError: worktrees.error?.message ?? null,
    loading: flows.isPending,
    refreshing: flows.isFetching || (hasLocal && worktrees.isFetching),
    retryFlows,
    retryWorktrees,
    refreshAll,
  };
}
