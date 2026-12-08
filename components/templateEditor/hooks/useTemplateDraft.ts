'use client';
/**
 * The editor's draft state machine (§8 Phase 5): the in-memory template graph
 * the canvas and drawers edit, mirrored in a ref so undo/redo and the
 * keyboard handler read the live value even from closures that outlive a
 * render, plus the structural undo/redo snapshots and the "unsaved changes"
 * meta (dirty flag + transient notice) that travel with every edit.
 */
import { useCallback, useMemo } from 'react';
import type { Draft } from '../draft';
import { resolveEditorNodePatch, type EditorNodePatch } from '../types';
import { useDraftState } from './useDraftState';
import { useDraftHistory } from './useDraftHistory';
import { useDraftHistoryKeyboard, useUnsavedChangesGuard } from './useDraftGuards';

export interface UndoRedoOptions {
  /** a structural snapshot may invalidate the open drawers' targets (a node
   *  key gone, edge indexes shifted) — the page closes them when this fires */
  onHistoryJump?: () => void;
}

export interface TemplateDraftMachine {
  /** the current draft (null until the server state is adopted) */
  draft: Draft | null;
  /** the live ref mirror — timers/closures read it without re-subscribing */
  draftRef: React.RefObject<Draft | null>;
  /** replace the draft without touching dirty/history (timers, auto-labels) */
  setDraft: (next: Draft | null | ((cur: Draft | null) => Draft | null)) => void;
  /** a structural edit: snapshots for undo when nodes/edges changed */
  apply: (next: Draft | ((cur: Draft) => Draft)) => void;
  /** one node's meta/config patch — meta-only, no snapshot */
  patchNode: (key: string, patch: EditorNodePatch) => void;
  /** adopt server state wholesale (initial load, post-save reload): history resets */
  replaceDraft: (next: Draft) => void;
  undo: () => void;
  redo: () => void;
  canUndo: boolean;
  canRedo: boolean;
  dirty: boolean;
  setDirty: (next: boolean) => void;
  /**
   * The graph-dirty signal (see useDraftState): true when the draft's
   * nodes/edges changed since the last server adoption. The save payload
   * sends `nodes`/`edges` only when this is set — meta-only saves
   * (name/description/trigger) stop rewriting the graph wholesale.
   */
  graphDirtyRef: React.RefObject<boolean>;
  notice: string | null;
  setNotice: (next: string | null) => void;
  /** bumped on every local edit — Save compares before adopting server state */
  editGenerationRef: React.RefObject<number>;
}

export function useTemplateDraft(initial: Draft | null, opts: UndoRedoOptions = {}): TemplateDraftMachine {
  const { draft, draftRef, setDraft, editGenerationRef, dirty, setDirty, graphDirtyRef, notice, setNotice } =
    useDraftState(initial);
  const setGraphDirty = useCallback(
    (next: boolean) => {
      graphDirtyRef.current = next;
    },
    [graphDirtyRef]
  );
  const { undo, redo, canUndo, canRedo, apply, replaceDraft } = useDraftHistory({
    draftRef,
    setDraft,
    editGenerationRef,
    setDirty,
    setGraphDirty,
    setNotice,
    onHistoryJump: opts.onHistoryJump,
  });

  useDraftHistoryKeyboard({ draftRef, undo, redo });
  useUnsavedChangesGuard(dirty);

  const patchNode = useCallback(
    (key: string, patch: EditorNodePatch) => {
      apply(cur => ({
        ...cur,
        nodes: cur.nodes.map(p => (p.key === key ? resolveEditorNodePatch(p, patch) : p)),
      }));
    },
    [apply]
  );

  return useMemo(
    () => ({
      draft,
      draftRef,
      setDraft,
      apply,
      patchNode,
      replaceDraft,
      undo,
      redo,
      canUndo,
      canRedo,
      dirty,
      setDirty,
      graphDirtyRef,
      notice,
      setNotice,
      editGenerationRef,
    }),
    [draft, setDraft, apply, patchNode, replaceDraft, undo, redo, canUndo, canRedo, dirty, notice, setDirty, setNotice, editGenerationRef, graphDirtyRef, draftRef]
  );
}
