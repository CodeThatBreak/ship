'use client';
import { queryOptions } from '@tanstack/react-query';
import { queryKeys } from '@/constants/queryKeys';
import { useQuery } from '@/hooks/api/useQuery';
import { apiGet } from '@/hooks/api/utils/apiClient';
import type { NodeRow } from '@/types/templates';

/** Payload of GET /api/node-templates (loosely-typed engine rows). */
type NodeTemplatesPayload = { nodeTemplates: NodeRow[] };

/**
 * The catalog's node-template list — hydrated by the server page through
 * prefetch + HydrationBoundary. Mutations invalidate `queryKeys.nodeTemplates`.
 */
export function useNodeList() {
  return useQuery(
    queryOptions({
      queryKey: queryKeys.nodeTemplates,
      queryFn: ({ signal }) =>
        apiGet<NodeTemplatesPayload>('/api/node-templates', { signal }).then(payload => payload.nodeTemplates),
    })
  );
}
