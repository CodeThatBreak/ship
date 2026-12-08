'use client';
/**
 * The template editor (§8, Phase 5) — this route's client island, hydrated
 * by the server page (dehydrate + HydrationBoundary): a drag-drop canvas
 * (@xyflow/react over the template graph) with drawers for node and edge
 * configuration. Clicking a node opens its configurator in a drawer;
 * structural edits (add node, connect, delete) mutate a local draft that
 * replaces the template graph wholesale on Save (⌘Z / ⇧⌘Z undo/redo);
 * node drags sync x/y immediately through the positions-only PATCH. Leaving
 * with unsaved changes is guarded (beforeunload + a styled confirm on the
 * back link). Built-in templates are read-only — duplicate from the gallery
 * to customize.
 *
 * The container composes the feature's state machines (the draft machine,
 * node positions, live validation) and hooks (placements, derived contract
 * reads); the header, notices, drawers and canvas are presentational
 * children. All editor interactivity stays client-side.
 */
import { useCallback, useMemo, useRef } from 'react';
import type { BuilderApi } from '@/components/templateEditor/components/builder/BuilderCanvas';
import { useTemplateDraft } from '@/components/templateEditor/hooks/useTemplateDraft';
import type { Draft } from '@/components/templateEditor/draft';
import { useNodePositions } from '@/components/templateEditor/hooks/useNodePositions';
import { useTemplateValidation } from '@/components/templateEditor/hooks/useTemplateValidation';
import { EditorHeader } from './components/header/EditorHeader';
import { EditorNotices } from './components/header/EditorNotices';
import { ActiveFlowsBanner } from './components/ActiveFlowsBanner';
import { EditorCanvas } from './components/canvas/EditorCanvas';
import { EditorDrawers } from './components/drawers/EditorDrawers';
import { EditorLeaveConfirm } from './components/dialogs/EditorLeaveConfirm';
import { EditorLoading } from './components/states/EditorLoading';
import { EditorError } from './components/states/EditorError';
import {
  detailToDraft,
  positionsOf,
  useRepoChoices,
  useTaskProviders,
  useTemplateDetail,
} from './hooks/useEditorQueries';
import { useInstanceContracts } from './hooks/useInstanceContracts';
import { useEditorActions } from './hooks/useEditorActions';
import { useEditorSave } from './hooks/useEditorSave';
import { usePendingWriteFlushes } from './hooks/usePendingWriteFlushes';
import { useEditorNavigation } from './hooks/useEditorNavigation';
import { useAdoptTemplateDetail } from './hooks/useAdoptTemplateDetail';
import { useEditorCanvasHandlers } from './hooks/useEditorCanvasHandlers';
import { EDITOR_MESSAGES } from './constants/editorMessages';

export interface TemplateEditorProps {
  /** the owning template's route param — validated server-side (page.tsx) */
  templateId: string;
}

export function TemplateEditor({ templateId }: TemplateEditorProps) {
  const detailQuery = useTemplateDetail(templateId);
  const providersQuery = useTaskProviders();
  const reposQuery = useRepoChoices();

  // undo/redo may invalidate the open drawers — the actions hook registers
  // its closer here (the machine reads the ref at every history jump)
  const drawerCloser = useRef<() => void>(() => {});
  const onHistoryJump = useCallback(() => {
    drawerCloser.current();
  }, []);

  // the hydrated detail seeds the draft + canvas layout on the first render
  // (the state initializers below adopt it; refetches adopt via replaceDraft)
  const boot = useMemo(() => (detailQuery.data ? detailToDraft(detailQuery.data) : null), [detailQuery.data]);

  const machine = useTemplateDraft(boot?.draft ?? null, { onHistoryJump });
  const layout = useNodePositions(
    templateId,
    Boolean(machine.draft?.template.isBuiltin),
    boot && detailQuery.data ? positionsOf(detailQuery.data) : null
  );
  const validation = useTemplateValidation(machine.draft);
  const contracts = useInstanceContracts(machine.draft);
  const { register: registerPendingFlush, flushAll: flushPendingWrites } = usePendingWriteFlushes();
  const { dirty, replaceDraft } = machine;
  const { resetPositions } = layout;

  useAdoptTemplateDetail({
    detailQuery,
    dirty,
    replaceDraft,
    resetPositions,
  });

  /** the canvas's screen→flow helper (palette placements go to viewport center) */
  const builderApi = useRef<BuilderApi | null>(null);
  const registerBuilderApi = useCallback((api: BuilderApi) => {
    builderApi.current = api;
  }, []);

  const navigation = useEditorNavigation({ dirty: machine.dirty, setDirty: machine.setDirty });

  const actions = useEditorActions({
    machine,
    layout,
    builderApi,
    drawerCloser,
  });
  const { scheduleSave } = layout;
  const { onNodeOpen, onEdgeOpen, onNodeMove, onPaneClick } = useEditorCanvasHandlers({ actions, layout });

  // structural Save (validate → PATCH → clear badges → refresh hook/version):
  // the whole flow lives in the hook — the container only surfaces its states
  const saveApi = useEditorSave({
    machine,
    layout,
    validation,
    detailQuery,
    flushPendingWrites,
  });

  if (!machine.draft) {
    // the island renders with server-hydrated data; without it (a failed
    // hydration/unreachable template) show the error way back, else skeleton
    if (detailQuery.isError) {
      return (
        <EditorError
          message={detailQuery.error?.message ?? EDITOR_MESSAGES.DETAIL_LOAD_FAILED}
          onRetry={() => void detailQuery.refetch()}
        />
      );
    }
    return <EditorLoading />;
  }

  const draft: Draft = machine.draft;
  const readonly = Boolean(draft.template.isBuiltin);

  return (
    <main className="fixed inset-0 flex flex-col bg-background">
      <EditorHeader
        template={draft.template}
        readonly={readonly}
        dirty={machine.dirty}
        saving={saveApi.saving}
        onBack={navigation.onBack}
        onOpenSettings={() => navigation.setSettingsOpen(true)}
        onSave={saveApi.save}
      />

      {(saveApi.error || machine.notice) && (
        <EditorNotices
          message={saveApi.error ?? machine.notice}
          isError={Boolean(saveApi.error)}
          onDismiss={() => {
            saveApi.setError(null);
            machine.setNotice(null);
          }}
        />
      )}

      {/* the running-flows banner — informational, off the hydrated detail
          (0 while the detail is absent keeps the banner hidden) */}
      <ActiveFlowsBanner activeFlows={detailQuery.data?.activeFlows ?? 0} />

      <EditorCanvas
        templateId={draft.template.id}
        nodes={draft.nodes}
        edges={draft.edges}
        positions={layout.positions}
        selectedNodeKey={actions.nodeDrawer ?? actions.placedKey}
        selectedEdgeIndex={actions.edgeDrawer}
        readonly={readonly}
        branchChoices={contracts.branchChoices}
        nodeProblems={validation.nodeProblems}
        edgeProblems={validation.edgeProblems}
        catalogEpoch={saveApi.catalogEpoch}
        onNodeOpen={onNodeOpen}
        onEdgeOpen={onEdgeOpen}
        onNodeMove={onNodeMove}
        onNodeDragStop={scheduleSave}
        onConnect={actions.addEdge}
        onNodeRemove={actions.removeNodeKey}
        onEdgeRemove={actions.removeEdge}
        onNodeDuplicate={actions.duplicateNode}
        onTidyLayout={actions.tidyLayout}
        canUndo={machine.canUndo}
        canRedo={machine.canRedo}
        onUndo={machine.undo}
        onRedo={machine.redo}
        onPaneClick={onPaneClick}
        onAddCatalogNode={actions.addCatalogNode}
        onAddKindNode={actions.addKindNode}
        onApi={registerBuilderApi}
      />

      <EditorDrawers
        draft={draft}
        readonly={readonly}
        actions={actions}
        machine={machine}
        validation={validation}
        contracts={contracts}
        registerPendingFlush={registerPendingFlush}
        settingsOpen={navigation.settingsOpen}
        onSettingsOpenChange={navigation.setSettingsOpen}
        providersQuery={providersQuery}
        reposQuery={reposQuery}
      />

      <EditorLeaveConfirm
        open={navigation.confirmLeave}
        onKeep={navigation.keepEditing}
        onLeave={navigation.leaveWithoutSaving}
      />
    </main>
  );
}
