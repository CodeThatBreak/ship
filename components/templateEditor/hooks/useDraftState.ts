'use client';

import { useCallback, useRef, useState } from 'react';
import type { Draft } from '../draft';

export interface DraftState {
  /** the current draft (null until the server state is adopted) */
  draft: Draft | null;
  /** the live ref mirror — timers/closures read it without re-subscribing */
  draftRef: React.RefObject<Draft | null>;
  /** replace the draft without touching dirty/history (timers, auto-labels) */
  setDraft: (next: Draft | null | ((cur: Draft | null) => Draft | null)) => void;
  /** bumped on every local edit — Save compares before adopting server state */
  editGenerationRef: React.RefObject<number>;
  dirty: boolean;
  setDirty: (next: boolean) => void;
  /**
   * The graph-dirty signal (flow-lifecycle plan §2.2): true when the draft's
   * nodes/edges arrays changed since the last server adoption. The Save
   * payload spreads `nodes`/`edges` in only when this is set, so meta-only
   * saves (name/description/trigger) stop rewriting the graph wholesale.
   * Deliberately a ref: Save reads it inside its callback without
   * subscribing every keystroke to it. Undo/redo jumps mark it too — a
   * restored snapshot is a different array identity even when the content
   * matches the server, and over-marking only costs a redundant (idempotent)
   * graph save, never a dropped edit.
   */
  graphDirtyRef: React.RefObject<boolean>;
  notice: string | null;
  setNotice: (next: string | null) => void;
}

/** The editor's base draft state: the draft plus its live ref mirror, the
 *  edit generation, the "unsaved changes" meta (dirty flag + notice), and
 *  the graph-dirty ref the save payload keys on. */
export function useDraftState(initial: Draft | null): DraftState {
  const [draft, setDraftState] = useState<Draft | null>(initial);
  /** the draft mirrored in a ref — undo/redo and the keyboard handler read the
   *  live value even from closures that outlive a render */
  const draftRef = useRef<Draft | null>(initial);
  const editGenerationRef = useRef(0);
  const graphDirtyRef = useRef(false);
  const setDraft = useCallback((next: Draft | null | ((cur: Draft | null) => Draft | null)) => {
    const resolved = typeof next === 'function' ? next(draftRef.current) : next;
    draftRef.current = resolved;
    setDraftState(resolved);
  }, []);
  const [dirty, setDirty] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  return {
    draft,
    draftRef,
    setDraft,
    editGenerationRef,
    dirty,
    setDirty,
    graphDirtyRef,
    notice,
    setNotice,
  };
}
