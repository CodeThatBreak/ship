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
  notice: string | null;
  setNotice: (next: string | null) => void;
}

/** The editor's base draft state: the draft plus its live ref mirror, the
 *  edit generation, and the "unsaved changes" meta (dirty flag + notice). */
export function useDraftState(initial: Draft | null): DraftState {
  const [draft, setDraftState] = useState<Draft | null>(initial);
  /** the draft mirrored in a ref — undo/redo and the keyboard handler read the
   *  live value even from closures that outlive a render */
  const draftRef = useRef<Draft | null>(initial);
  const editGenerationRef = useRef(0);
  const setDraft = useCallback((next: Draft | null | ((cur: Draft | null) => Draft | null)) => {
    const resolved = typeof next === 'function' ? next(draftRef.current) : next;
    draftRef.current = resolved;
    setDraftState(resolved);
  }, []);
  const [dirty, setDirty] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  return { draft, draftRef, setDraft, editGenerationRef, dirty, setDirty, notice, setNotice };
}
