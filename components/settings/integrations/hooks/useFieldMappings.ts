'use client';
import { useQuery } from '@tanstack/react-query';
import { queryKeys } from '@/constants/queryKeys';
import { errorMessageOf } from '@/hooks/api/helpers/apiHelpers';
import { useMutation } from '@/hooks/api/useMutation';
import { apiQueryOptions } from '@/hooks/api/utils/apiQueryOptions';
import type { TaskFieldMappingConfig } from '@/modules/taskMapping/types';
import { INSTANCE_SURFACE } from '../constants/providers';

/**
 * Server state for an instance's field-mapping rules
 * (docs/canonical-task-fields-plan.md). Read through the one queryOptions
 * factory for its query key; the save mutation PATCHes the instance endpoint
 * and invalidates the rules read, the instance list and the whole live feed
 * (the feed recomputes canonical values under the new rules on its next
 * fetch — its 60 s server cache may still serve old values until then).
 */

/** Payload of GET /api/task-instances/[kind]/[id]/field-mappings. */
export type FieldMappingsPayload = { mappings: TaskFieldMappingConfig | null };

/** The one queryOptions factory for an instance's field-mapping rules. */
export const fieldMappingsQueryOptions = (kind: string, id: string) =>
  apiQueryOptions<FieldMappingsPayload>({
    key: queryKeys.integrations.fieldMappings(kind, id),
    url: `/api/task-instances/${kind}/${id}/field-mappings`,
  });

/** An instance's stored rules (null = provider defaults only) with load state. */
export const useFieldMappings = (kind: string, id: string) => {
  const query = useQuery(fieldMappingsQueryOptions(kind, id));
  return {
    mappings: query.data?.mappings ?? null,
    isPending: query.isPending,
    isError: query.isError,
    errorMessage: errorMessageOf(query.error),
    refetch: () => query.refetch(),
  };
};

/** Replace the instance's rules (PATCH with `fieldMappings`), invalidating
 *  the affected keys on settle. */
export const usePutFieldMappings = (kind: string, id: string) =>
  useMutation<TaskFieldMappingConfig, { ok: true }>({
    method: 'PATCH',
    url: () => `/api/task-instances/${kind}/${id}`,
    body: (config: TaskFieldMappingConfig) => ({ fieldMappings: config }),
    invalidates: () => [
      queryKeys.integrations.fieldMappings(kind, id),
      queryKeys.integrations.instances(INSTANCE_SURFACE.TASK, kind),
      queryKeys.tasks.liveScope,
    ],
  });