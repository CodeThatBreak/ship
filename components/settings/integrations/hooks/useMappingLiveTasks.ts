'use client';
import { useQuery } from '@tanstack/react-query';
import { liveTaskParams, liveTasksQueryOptions } from '@/components/tasks/hooks/useLiveTasks';
import { TASK_ASSIGNEE, TASK_FILTER } from '@/constants/tasks';

/**
 * The live feed read behind the mapping editor's "unmapped labels" quick-add:
 * the whole feed (assignee=any, no text filter) — the same query key the
 * tasks table uses for that filter-set, so the editor shares its cache and
 * the save mutation's `tasks.liveScope` invalidation reaches it too.
 *
 * The feed browses the ACTIVE (first) instance only — callers must gate the
 * quick-add list on the edited instance being the active one.
 */
const MAPPING_LIVE_PARAMS = liveTaskParams({ [TASK_FILTER.ASSIGNEE]: TASK_ASSIGNEE.ANY }, '');

export const useMappingLiveTasks = () => {
  const query = useQuery(liveTasksQueryOptions(MAPPING_LIVE_PARAMS));
  return {
    tasks: query.data?.tasks ?? [],
    isPending: query.isPending,
    isError: query.isError,
    refetch: () => query.refetch(),
  };
};