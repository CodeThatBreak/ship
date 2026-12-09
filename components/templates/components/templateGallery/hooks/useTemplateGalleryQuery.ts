'use client';
import { useCallback } from 'react';
import { useTemplateList } from '../../../hooks/useTemplateList';

const EMPTY_TEMPLATES: never[] = [];

/**
 * Data layer for the gallery screen: fetches the rows (server-prefetched
 * HydrationBoundary data under the same key, then refetched on invalidation),
 * and exposes refetch intents. No view state, mutations, or navigation —
 * that's `useTemplateGalleryState`, which consumes this hook's result.
 */
export function useTemplateGalleryQuery() {
  const templatesQuery = useTemplateList();

  const data = templatesQuery.data ?? EMPTY_TEMPLATES;

  const { refetch } = templatesQuery;

  const refreshAll = useCallback(() => {
    void refetch();
  }, [refetch]);

  return {
    data,
    listError: templatesQuery.error?.message ?? null,
    loading: templatesQuery.isPending,
    refreshing: templatesQuery.isFetching,
    refreshAll,
  };
}
