'use client';
import { useLiveTasks } from '../../../hooks/useLiveTasks';

/**
 * Data layer for the tasks screen: the live feed for the current filter-set
 * (see `useLiveTasks` — filter changes keep the previous list on screen,
 * forced refresh bypasses the route cache). Unlike the flows/gallery query
 * hooks the feed is keyed by screen state (`filters` + debounced `text`),
 * so this hook takes them as input and `useTasksViewState` composes it.
 * No view state or navigation here.
 */
export function useTasksViewQuery(filters: Record<string, string>, text: string) {
  const feed = useLiveTasks(filters, text);

  return {
    tasks: feed.tasks,
    loading: feed.pending && feed.tasks.length === 0,
    refreshing: feed.refetching || feed.refreshing,
    staleError: feed.staleError ?? null,
    queryError: feed.queryError,
    refreshError: feed.refreshError ?? null,
    forceRefresh: feed.forceRefresh,
  };
}
