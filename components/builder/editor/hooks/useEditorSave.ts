'use client';
/**
 * The editor's structural Save flow (page-local): validate → PATCH the whole
 * graph → apply the structured problems → refresh the hydrated detail (the
 * hook/version + the always-provisioned webhook) → reseed the draft machine.
 * Owns the save/error surface state and the catalog epoch the palette keys
 * its cache off.
 */
import { useCallback, useState } from 'react';
import type { UseQueryResult } from '@tanstack/react-query';
import { useQueryClient } from '@tanstack/react-query';
import { collectPendingDefs } from '@/components/templateEditor/draft';
import { problemsMessage, type TemplateValidationApi } from '@/components/templateEditor/hooks/useTemplateValidation';
import type { NodePositionsApi } from '@/components/templateEditor/hooks/useNodePositions';
import type { TemplateDraftMachine } from '@/components/templateEditor/hooks/useTemplateDraft';
import type { TemplateEditorDetail } from '@/types/templateEditor';
import { queryKeys } from '@/constants/queryKeys';
import { errorMessageOf } from '@/hooks/fetchJson';
import { apiFetch } from '@/hooks/localApiToken';
import { detailToDraft, positionsOf } from './useEditorQueries';
import { editorSaveErrorFromResponse, shouldAdoptServerDraftAfterSave } from '../utils/editorSaveResponse';
import { EDITOR_MESSAGES } from '../constants/editorMessages';

export interface EditorSaveDeps {
  machine: TemplateDraftMachine;
  layout: NodePositionsApi;
  validation: TemplateValidationApi;
  /** the hydrated detail query — refetched after Save (hook/version sync) */
  detailQuery: UseQueryResult<TemplateEditorDetail, Error>;
  /** flush trailing debounced prompt/config writes before snapshotting */
  flushPendingWrites: () => void;
}

export interface EditorSaveApi {
  saving: boolean;
  /** the last save's error (also covers the validate-blocker wall) */
  error: string | null;
  setError: (next: string | null) => void;
  /** bumped after a Save that may have created catalog rows — the palette
   *  re-fetches so new Library rows show up (Phase 2) */
  catalogEpoch: number;
  save: () => void;
}

export function useEditorSave(deps: EditorSaveDeps): EditorSaveApi {
  const { machine, layout, validation, detailQuery, flushPendingWrites } = deps;
  const { draftRef, editGenerationRef, graphDirtyRef, replaceDraft, setDirty, setNotice } = machine;
  const { positions, resetPositions } = layout;
  const queryClient = useQueryClient();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [catalogEpoch, setCatalogEpoch] = useState(0);

  const runSave = useCallback(async () => {
    flushPendingWrites();
    const generationAtStart = editGenerationRef.current;
    const d = draftRef.current;
    if (!d) return;
    setSaving(true);
    setError(null);
    try {
      const problems = await validation.validate(d);
      if (problems.length) {
        setError(problemsMessage(problems));
        return;
      }
      const newNodeTemplates = collectPendingDefs(d);
      // graph-dirty saves carry the full nodes/edges payload; meta-only saves
      // (name/description/trigger) leave the server's graph untouched — the
      // signal is the draft machine's graphDirtyRef (any nodes/edges array
      // mutation marks it, server adoption clears it — see useDraftState)
      const graphChanged = graphDirtyRef.current;
      const res = await apiFetch(`/api/templates/${d.template.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: d.template.name,
          description: d.template.description,
          trigger: d.template.trigger,
          ...(newNodeTemplates.length ? { newNodeTemplates: newNodeTemplates } : {}),
          ...(graphChanged
            ? {
                nodes: d.nodes.map(n => ({
                  key: n.key,
                  nodeTemplateId: n.nodeTemplateId,
                  label: n.overrideLabel ?? null,
                  trigger: n.trigger,
                  joinMode: n.joinMode,
                  config: n.config,
                  inputMap: n.inputMap,
                  x: positions[n.key]?.x ?? null,
                  y: positions[n.key]?.y ?? null,
                })),
                edges: d.edges.map(e => ({
                  from: e.from,
                  to: e.to,
                  kind: e.kind,
                  label: e.label,
                  condition: e.condition,
                })),
              }
            : {}),
        }),
      });
      const r = (await res.json().catch(() => null)) as { error?: string } | null;
      const saveError = editorSaveErrorFromResponse(res.ok, res.status, r);
      if (saveError) {
        setError(saveError);
        return;
      }

      if (shouldAdoptServerDraftAfterSave(generationAtStart, editGenerationRef.current)) {
        setNotice(EDITOR_MESSAGES.SAVED_NEW_VERSION);
        setDirty(false);
        validation.clear();
        if (newNodeTemplates.length) setCatalogEpoch(e => e + 1);
        const refreshed = await detailQuery.refetch();
        if (refreshed.data) {
          replaceDraft(detailToDraft(refreshed.data).draft);
          resetPositions(positionsOf(refreshed.data));
        }
      } else {
        setNotice(EDITOR_MESSAGES.SAVED_KEPT_LOCAL_EDITS);
      }

      await queryClient.invalidateQueries({ queryKey: queryKeys.templatesGallery });
    } catch (e) {
      setError(errorMessageOf(e) ?? EDITOR_MESSAGES.SAVE_FAILED);
    } finally {
      setSaving(false);
    }
  }, [
    draftRef,
    editGenerationRef,
    graphDirtyRef,
    replaceDraft,
    setDirty,
    setNotice,
    positions,
    resetPositions,
    validation,
    detailQuery,
    flushPendingWrites,
    queryClient,
  ]);

  return {
    saving,
    error,
    setError,
    catalogEpoch,
    save: () => void runSave(),
  };
}
