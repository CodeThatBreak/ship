'use client';
/**
 * The editor's leave guard: the unsaved-changes confirm (beforeunload is the
 * browser's own) and the flow-settings drawer's open state. Navigation targets
 * queue in a ref while the confirm is open, then replay on "Leave".
 */
import { useCallback, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { APP_ROUTES } from '@/constants/routes';
import { useNavigationGuard, type BlockedNavigation } from '@/hooks/useNavigationGuard';

export interface UseEditorNavigationOptions {
  dirty: boolean;
  /** clears the draft's dirty flag when the user confirms leaving without saving */
  setDirty: (next: boolean) => void;
}

export interface EditorNavigationApi {
  settingsOpen: boolean;
  setSettingsOpen: (open: boolean) => void;
  confirmLeave: boolean;
  onBack: () => void;
  keepEditing: () => void;
  leaveWithoutSaving: () => void;
}

export function useEditorNavigation({ dirty, setDirty }: UseEditorNavigationOptions): EditorNavigationApi {
  const router = useRouter();
  const [settingsOpen, setSettingsOpen] = useState(false);
  /** the styled "leave with unsaved changes?" confirm on the back link */
  const [confirmLeave, setConfirmLeave] = useState(false);
  const pendingNavigation = useRef<BlockedNavigation | null>(null);

  const requestLeave = useCallback((target: BlockedNavigation) => {
    pendingNavigation.current = target;
    setConfirmLeave(true);
  }, []);

  useNavigationGuard(dirty, { onBlocked: requestLeave });

  const onBack = useCallback(() => {
    if (dirty) requestLeave({ kind: 'link', href: APP_ROUTES.TEMPLATES });
    else router.push(APP_ROUTES.TEMPLATES);
  }, [dirty, requestLeave, router]);

  const keepEditing = useCallback(() => {
    pendingNavigation.current = null;
    setConfirmLeave(false);
  }, []);

  const leaveWithoutSaving = useCallback(() => {
    setConfirmLeave(false);
    setDirty(false);
    const target = pendingNavigation.current;
    pendingNavigation.current = null;
    if (target?.kind === 'history-back') {
      window.history.back();
      return;
    }
    if (target?.kind === 'link') {
      router.push(target.href);
      return;
    }
    router.push(APP_ROUTES.TEMPLATES);
  }, [setDirty, router]);

  return { settingsOpen, setSettingsOpen, confirmLeave, onBack, keepEditing, leaveWithoutSaving };
}
