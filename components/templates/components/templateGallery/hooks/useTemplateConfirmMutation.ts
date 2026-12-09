'use client';
import { useCallback, useState } from 'react';
import { useMutation } from '@/hooks/api/useMutation';
import { errorMessageOf } from '@/hooks/api/helpers/apiHelpers';
import type { ApiMutationOptions } from '@/hooks/api/types/apiTypes';
import type { TemplateRow } from '@/types/templates';

/**
 * Pending-confirm state shared by confirmatory gallery mutations: the
 * template awaiting confirmation, one mutation keyed by that template, and
 * the dialog props derived from them (`busy`/`errorMessage` scoped to the
 * pending template's variables, so a stale failure never shows for a
 * different template). Success clears the pending template; `request`
 * resets any previous mutation state first.
 */
export function useTemplateConfirmMutation<TData>(opts: Omit<ApiMutationOptions<TemplateRow, TData>, 'onSuccess'>) {
  const [pendingTemplate, setPendingTemplate] = useState<TemplateRow | null>(null);

  const mutation = useMutation<TemplateRow, TData>({
    ...opts,
    onSuccess: () => setPendingTemplate(null),
  });
  const { mutate, reset } = mutation;

  const request = useCallback(
    (template: TemplateRow) => {
      reset();
      setPendingTemplate(template);
    },
    [reset]
  );

  const confirm = useCallback((template: TemplateRow) => mutate(template), [mutate]);

  const close = useCallback(() => {
    reset();
    setPendingTemplate(null);
  }, [reset]);

  const forPendingTemplate = pendingTemplate !== null && mutation.variables?.id === pendingTemplate.id;

  return {
    pendingTemplate,
    busy: forPendingTemplate && mutation.isPending,
    errorMessage: forPendingTemplate ? errorMessageOf(mutation.error) : null,
    isPending: mutation.isPending,
    request,
    confirm,
    close,
  };
}
