/**
 * Stamp for the one queryOptions factory per query key (feature-local
 * `queries.ts` files own the factories; this helper owns the shape, and
 * hooks/api/useQuery.ts wraps it for inline reads). Returns a plain TanStack
 * options object so useQuery/fetchQuery/prefetchQuery and SSR hydration
 * all share it. The queryFn forwards TanStack's abort signal to the
 * transport.
 *
 * URLs are plain literals (or feature-local consts) colocated at the
 * factory site — no URL registry or builder functions.
 * See docs/query-mutation-infra-plan.md.
 */
import { keepPreviousData, queryOptions } from '@tanstack/react-query';

import { apiGet } from '@/hooks/api/utils/apiClient';
import type { ApiQueryOptionsInput } from '@/hooks/api/types/apiTypes';

export const apiQueryOptions = <TData, TSelect = TData>(opts: ApiQueryOptionsInput<TData, TSelect>) =>
  queryOptions({
    queryKey: opts.key,
    queryFn: ({ signal }) => apiGet<TData>(opts.url, { params: opts.params, signal }),
    staleTime: opts.staleTime,
    enabled: opts.enabled,
    select: opts.select,
    refetchInterval: opts.refetchInterval,
    placeholderData: opts.placeholderData === 'keepPreviousData' ? keepPreviousData : undefined,
  });
