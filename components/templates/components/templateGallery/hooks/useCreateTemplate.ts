'use client';
import { useCallback } from 'react';
import { useRouter } from 'next/navigation';
import { useMutation } from '@/hooks/api/useMutation';
import { queryKeys } from '@/constants/queryKeys';

/**
 * "New template" state for the gallery: creates an *Untitled flow* instantly
 * and opens the editor — the name is edited in the editor's Flow settings,
 * not here (no name dialog speed bump). Success invalidates the list and
 * navigates to the new template; a failure surfaces as `error` for the
 * screen's table error slot.
 */
export function useCreateTemplate() {
  const router = useRouter();

  const mutation = useMutation<void, { id: string }>({
    method: 'POST',
    url: () => '/api/templates',
    body: () => ({}),
    invalidates: () => [queryKeys.templatesGallery],
    onSuccess: ({ id }) => router.push(`/templates/${id}`),
  });
  const { mutate, isPending, error } = mutation;

  const create = useCallback(() => mutate(undefined as void), [mutate]);

  return { create, isPending, error };
}
