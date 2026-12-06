'use client';
/**
 * Adopts fresh detail-payload data into the live draft (and canvas layout)
 * unless the draft has unsaved edits. The adopted timestamp is recorded before
 * the dirty guard so a refetch that lands while dirty doesn't stay queued and
 * adopt stale cache data when Save clears dirty.
 */
import { useEffect, useRef } from 'react';
import type { UseQueryResult } from '@tanstack/react-query';
import type { TemplateEditorDetail } from '@/types/templateEditor';
import type { TemplateDraftMachine } from '@/components/templateEditor/hooks/useTemplateDraft';
import type { NodePositionsApi } from '@/components/templateEditor/hooks/useNodePositions';
import { detailToDraft, positionsOf } from './useEditorQueries';

export interface UseAdoptTemplateDetailOptions {
  detailQuery: UseQueryResult<TemplateEditorDetail, Error>;
  dirty: boolean;
  replaceDraft: TemplateDraftMachine['replaceDraft'];
  resetPositions: NodePositionsApi['resetPositions'];
}

export function useAdoptTemplateDetail({
  detailQuery,
  dirty,
  replaceDraft,
  resetPositions,
}: UseAdoptTemplateDetailOptions): void {
  const adoptedDetailAt = useRef<number | undefined>(detailQuery.dataUpdatedAt);

  useEffect(() => {
    if (!detailQuery.data) return;
    const updatedAt = detailQuery.dataUpdatedAt;
    if (adoptedDetailAt.current === updatedAt) return;
    adoptedDetailAt.current = updatedAt;
    if (dirty) return;
    replaceDraft(detailToDraft(detailQuery.data).draft);
    resetPositions(positionsOf(detailQuery.data));
  }, [detailQuery.data, detailQuery.dataUpdatedAt, dirty, replaceDraft, resetPositions]);
}
