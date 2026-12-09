/**
 * Declarative read hook — the read-side counterpart of hooks/api/useMutation.ts.
 * Two call shapes, one unconditional TanStack call underneath:
 *
 * - input form: `useQuery({ key, url, params?, … })` — inline reads
 *   (colocated literal URL; key from constants/queryKeys.ts).
 * - options form: `useQuery(apiQueryOptions(…))` / any TanStack
 *   `queryOptions(…)` — prebuilt factories (feature `queries.ts`), which
 *   remain the SSR/`prefetchQuery` sharing path.
 *
 * See docs/query-mutation-infra-plan.md.
 */
import { useQuery as useTanStackQuery, type UseQueryOptions, type UseQueryResult } from '@tanstack/react-query';

import { apiQueryOptions } from '@/hooks/api/utils/apiQueryOptions';
import type { ApiQueryOptionsInput } from '@/hooks/api/types/apiTypes';

export function useQuery<TData, TSelect = TData>(
  opts: ApiQueryOptionsInput<TData, TSelect>
): UseQueryResult<TSelect, Error>;
export function useQuery<
  TQueryFnData,
  TError = Error,
  TData = TQueryFnData,
  TQueryKey extends readonly unknown[] = readonly unknown[],
>(opts: UseQueryOptions<TQueryFnData, TError, TData, TQueryKey>): UseQueryResult<TData, TError>;
export function useQuery(
  opts: ApiQueryOptionsInput<unknown, unknown> | UseQueryOptions<unknown, Error, unknown, readonly unknown[]>
): UseQueryResult<unknown, Error> {
  const options =
    'queryKey' in opts
      ? (opts as UseQueryOptions<unknown, Error, unknown, readonly unknown[]>)
      : apiQueryOptions(opts as ApiQueryOptionsInput<unknown, unknown>);
  return useTanStackQuery(options);
}
