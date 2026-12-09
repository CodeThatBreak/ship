'use client';
import { queryKeys } from '@/constants/queryKeys';
import type { TemplateRow } from '@/types/templates';
import { useTemplateConfirmMutation } from '../../../hooks/useTemplateConfirmMutation';

/**
 * Delete-template state for the gallery list: the destructive mutation
 * (remove template + its graph) over the shared pending-confirm state.
 * Success clears the pending template and invalidates the list query.
 */
export function useDeleteTemplate() {
  const { request, ...confirmState } = useTemplateConfirmMutation<TemplateRow, void>({
    method: 'DELETE',
    url: (template: TemplateRow) => `/api/templates/${template.id}`,
    invalidates: () => [queryKeys.templatesGallery],
  });

  return { ...confirmState, requestDelete: request };
}
