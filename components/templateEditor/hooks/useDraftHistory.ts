'use client';

import { useCallback, useRef, useState } from 'react';
import type { Draft } from '../draft';
import { planDraftHistoryAfterMutation } from '../utils/draftHistory';

interface UseDraftHistoryArgs {
  draftRef: React.RefObject<Draft | null>;
  setDraft: (next: Draft | null | ((cur: Draft | null) => Draft | null)) => void;
  editGenerationRef: React.RefObject<number>;
  setDirty: (next: boolean) => void;
  /** marks the save payload's graph-dirty signal (see useDraftState) */
  setGraphDirty: (next: boolean) => void;
  setNotice: (next: string | null) => void;
  /** a structural snapshot may invalidate the open drawers' targets (a node
   * key gone, edge indexes shifted) — the page closes them when this fires */
  onHistoryJump?: () => void;
}

/** Structural undo/redo over draft snapshots: `apply` plans a new snapshot on
 *  every mutation, `undo`/`redo` restore one, and `replaceDraft` resets the
 *  history when server state is adopted wholesale. Mutations that change the
 *  nodes/edges arrays also set the graph-dirty signal (see useDraftState). */
export function useDraftHistory({
  draftRef,
  setDraft,
  editGenerationRef,
  setDirty,
  setGraphDirty,
  setNotice,
  onHistoryJump,
}: UseDraftHistoryArgs) {
  const undoStack = useRef<Draft[]>([]);
  const redoStack = useRef<Draft[]>([]);
  /** bursts of structural edits (typing in a field) coalesce into one snapshot */
  const lastSnapAt = useRef(0);
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);
  const syncUndoFlags = useCallback(() => {
    setCanUndo(undoStack.current.length > 0);
    setCanRedo(redoStack.current.length > 0);
  }, []);
  const onHistoryJumpRef = useRef(onHistoryJump);
  onHistoryJumpRef.current = onHistoryJump;

  const bumpEditGeneration = useCallback(() => {
    editGenerationRef.current += 1;
  }, [editGenerationRef]);

  /** undo/redo restores a draft whose nodes/edges may differ from the current
   *  one — a drawer open on a now-different index would edit the wrong element */
  const jump = useCallback(
    (next: Draft) => {
      setDraft(next);
      setDirty(true);
      // a restored snapshot's arrays differ in identity from the server's —
      // over-marking graph-dirty is safe (an idempotent re-save); under-
      // marking could drop a restored edit from the save payload
      setGraphDirty(true);
      setNotice(null);
      bumpEditGeneration();
      onHistoryJumpRef.current?.();
      syncUndoFlags();
    },
    [setDraft, syncUndoFlags, bumpEditGeneration, setDirty, setGraphDirty, setNotice]
  );

  const undo = useCallback(() => {
    const prev = undoStack.current.pop();
    if (!prev) return;
    const cur = draftRef.current;
    if (cur) redoStack.current.push(cur);
    jump(prev);
  }, [jump, draftRef]);

  const redo = useCallback(() => {
    const next = redoStack.current.pop();
    if (!next) return;
    const cur = draftRef.current;
    if (cur) undoStack.current.push(cur);
    jump(next);
  }, [jump, draftRef]);

  /** adopt server state wholesale (initial load / post-save reload) —
   *  snapshots of a previous session's draft would rewind past what's on the
   *  server, so the history resets */
  const replaceDraft = useCallback(
    (next: Draft) => {
      undoStack.current = [];
      redoStack.current = [];
      lastSnapAt.current = 0;
      syncUndoFlags();
      setDraft(next);
      editGenerationRef.current = 0;
      setDirty(false);
      // server state adopted wholesale — the graph matches the server again
      setGraphDirty(false);
    },
    [setDraft, syncUndoFlags, editGenerationRef, setDirty, setGraphDirty]
  );

  const apply = useCallback(
    (nextOrUpdater: Draft | ((cur: Draft) => Draft)) => {
      const cur = draftRef.current;
      if (!cur) return;
      const next = typeof nextOrUpdater === 'function' ? nextOrUpdater(cur) : nextOrUpdater;
      const planned = planDraftHistoryAfterMutation(
        cur,
        next,
        {
          undo: undoStack.current,
          redo: redoStack.current,
          lastSnapAt: lastSnapAt.current,
        },
        Date.now()
      );
      undoStack.current = planned.undo;
      redoStack.current = planned.redo;
      lastSnapAt.current = planned.lastSnapAt;
      // node meta/config patches and structural edits both replace the nodes
      // array — both are part of the persisted graph, so both mark it dirty
      if (planned.structural) setGraphDirty(true);
      setDraft(next);
      setDirty(true);
      setNotice(null);
      bumpEditGeneration();
      syncUndoFlags();
    },
    [draftRef, setDraft, setDirty, setGraphDirty, setNotice, bumpEditGeneration, syncUndoFlags]
  );

  return { undo, redo, canUndo, canRedo, apply, replaceDraft };
}
