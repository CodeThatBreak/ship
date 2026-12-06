'use client';

import { useEffect } from 'react';
import type { Draft } from '../draft';

/** ⌘Z / Ctrl+Z (and ⇧ for redo) — skipped while typing so text fields keep
 *  their native undo, and inert on read-only built-ins. */
export function useDraftHistoryKeyboard({
  draftRef,
  undo,
  redo,
}: {
  draftRef: React.RefObject<Draft | null>;
  undo: () => void;
  redo: () => void;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== 'z') return;
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)) return;
      e.preventDefault();
      if (draftRef.current?.template.isBuiltin) return;
      if (e.shiftKey) redo();
      else undo();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [undo, redo, draftRef]);
}

/** Unsaved-changes guard: reload / tab close asks before discarding the draft. */
export function useUnsavedChangesGuard(dirty: boolean) {
  useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [dirty]);
}
