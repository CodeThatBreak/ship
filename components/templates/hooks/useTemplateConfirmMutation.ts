'use client';
import { useCallback, useState } from 'react';
import { useMutation } from '@/hooks/api/useMutation';
import { errorMessageOf } from '@/hooks/api/helpers/apiHelpers';
import type { ApiMutationOptions } from '@/hooks/api/types/apiTypes';

/**
 * Pending-confirm state shared by confirmatory template-list mutations
 * (gallery + node catalog deletes): the row awaiting confirmation, one
 * mutation keyed by that row, and the dialog props derived from them
 * (`busy`/`errorMessage` scoped to the pending row's variables, so a stale
 * failure never shows for a different row). Success clears the pending
 * row; `request` resets any previous mutation state first.
 */
export function useTemplateConfirmMutation<TRow extends { id: string }, TData>(
  opts: Omit<ApiMutationOptions<TRow, TData>, 'onSuccess'>
) {
  const [pendingRow, setPendingRow] = useState<TRow | null>(null);

  const mutation = useMutation<TRow, TData>({
    ...opts,
    onSuccess: () => setPendingRow(null),
  });
  const { mutate, reset } = mutation;

  const request = useCallback(
    (row: TRow) => {
      reset();
      setPendingRow(row);
    },
    [reset]
  );

  const confirm = useCallback((row: TRow) => mutate(row), [mutate]);

  const close = useCallback(() => {
    reset();
    setPendingRow(null);
  }, [reset]);

  const forPendingRow = pendingRow !== null && mutation.variables?.id === pendingRow.id;

  return {
    pendingRow,
    busy: forPendingRow && mutation.isPending,
    errorMessage: forPendingRow ? errorMessageOf(mutation.error) : null,
    isPending: mutation.isPending,
    request,
    confirm,
    close,
  };
}
