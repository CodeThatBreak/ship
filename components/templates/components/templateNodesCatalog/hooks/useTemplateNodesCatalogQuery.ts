'use client';
import { useCallback } from 'react';
import { useNodeList } from '../../../hooks/useNodeList';

const EMPTY_NODES: never[] = [];

/**
 * Data layer for the node-catalog screen: fetches the rows (server-prefetched
 * HydrationBoundary data under the same key, then refetched on invalidation),
 * and exposes refetch intents. No view state, mutations, or navigation —
 * that's `useTemplateNodesCatalogState`, which consumes this hook's result.
 */
export function useTemplateNodesCatalogQuery() {
  const nodesQuery = useNodeList();

  const data = nodesQuery.data ?? EMPTY_NODES;

  const { refetch } = nodesQuery;

  const refreshAll = useCallback(() => {
    void refetch();
  }, [refetch]);

  return {
    data,
    listError: nodesQuery.error?.message ?? null,
    loading: nodesQuery.isPending,
    refreshing: nodesQuery.isFetching,
    refreshAll,
  };
}
