'use client';
import { queryOptions } from '@tanstack/react-query';
import { queryKeys } from '@/constants/queryKeys';
import { useQuery } from '@/hooks/api/useQuery';
import { apiGet } from '@/hooks/api/utils/apiClient';
import type { TemplateRow } from '@/types/templates';

/** Payload of GET /api/templates (loosely-typed engine rows). */
type TemplatesPayload = { templates: TemplateRow[] };

/**
 * The gallery's template list — hydrated by the server page through
 * prefetch + HydrationBoundary (same keys as this hook). Mutations
 * invalidate `queryKeys.templatesGallery`; background refetches keep
 * the table visible (§2.8).
 */
export function useTemplateList() {
  return useQuery(
    queryOptions({
      queryKey: queryKeys.templatesGallery,
      queryFn: ({ signal }) => apiGet<TemplatesPayload>('/api/templates', { signal }).then(payload => payload.templates),
    })
  );
}
