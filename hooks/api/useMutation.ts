/**
 * Declarative mutation hook over the apiClient verbs — method/url/body are
 * declared once, invalidation keys are listed in `invalidates` and run on
 * settle (success and error) through the bound QueryClient. Caller
 * callbacks compose with invalidation; they never replace it. Optimistic
 * updates stay caller-owned via the pass-through `onMutate`.
 *
 * URLs are plain literals (dynamic segments as inline template literals)
 * colocated at the hook site. See docs/query-mutation-infra-plan.md.
 */
import { mutationOptions, useMutation as useTanStackMutation, useQueryClient } from '@tanstack/react-query';

import { apiDelete, apiPatch, apiPost, apiPut } from '@/hooks/api/utils/apiClient';
import { resolveBody, resolveMethod } from '@/hooks/api/helpers/apiHelpers';
import type { ApiMutationOptions } from '@/hooks/api/types/apiTypes';

export function useMutation<TVars, TData>(opts: ApiMutationOptions<TVars, TData>) {
  const queryClient = useQueryClient();
  return useTanStackMutation(
    mutationOptions({
      mutationFn: (vars: TVars): Promise<TData> => {
        const method = resolveMethod(opts.method, vars);
        const url = opts.url(vars);
        switch (method) {
          case 'PATCH':
            return apiPatch<TData>(url, resolveBody(opts.body, vars));
          case 'PUT':
            return apiPut<TData>(url, resolveBody(opts.body, vars));
          case 'DELETE':
            return apiDelete<TData>(url);
          case 'POST':
            return apiPost<TData>(url, resolveBody(opts.body, vars));
        }
      },
      onMutate: opts.onMutate,
      onSuccess: opts.onSuccess,
      onError: opts.onError,
      onSettled: async (data, error, vars) => {
        if (opts.invalidates) {
          const keys = opts.invalidates(vars, data);
          await Promise.all(keys.map(key => queryClient.invalidateQueries({ queryKey: key })));
        }
        opts.onSettled?.(data, error, vars);
      },
    })
  );
}
