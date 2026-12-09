'use client';
import { useCallback } from 'react';
import { useRouter } from 'next/navigation';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { throwIfNotOk } from '@/hooks/api/helpers/apiHelpers';
import { apiFetchRaw, apiPost } from '@/hooks/api/utils/apiClient';
import { queryKeys } from '@/constants/queryKeys';
import type { TemplateRow } from '@/types/templates';

/** Name prefix for the imported copy ("Copy <name>" server-side). */
const DUPLICATE_NAME_PREFIX = 'Copy';

/**
 * Duplicate-template state for the gallery: Duplicate = export YAML + import
 * (exercises the round-trip path) — a two-step transport the declarative
 * mutation hook cannot express, so the text export goes through the raw
 * hatch and the import through the typed POST. Success opens the copy; a
 * failure surfaces as `error` for the screen's table error slot.
 */
export function useDuplicateTemplate() {
  const router = useRouter();
  const queryClient = useQueryClient();

  const mutation = useMutation({
    mutationFn: async (template: TemplateRow) => {
      const res = await apiFetchRaw(`/api/templates/${template.id}/export`);
      await throwIfNotOk(res);
      const yaml = await res.text();
      return apiPost<{ id: string }>('/api/templates/import', { yaml, namePrefix: DUPLICATE_NAME_PREFIX });
    },
    onSuccess: ({ id }) => router.push(`/templates/${id}`),
    onSettled: () => void queryClient.invalidateQueries({ queryKey: queryKeys.templatesGallery }),
  });
  const { mutate, isPending, error } = mutation;

  const duplicate = useCallback((template: TemplateRow) => mutate(template), [mutate]);

  return { duplicate, isPending, error };
}
