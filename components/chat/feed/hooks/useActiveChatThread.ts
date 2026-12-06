import { useMemo } from 'react';

import type { ChatTab } from '../../types/chat';

/**
 * Resolves the thread strip's active tab and the feed's thread filter
 * (`messages.thread`): the marked-main tab is the unthreaded main
 * conversation (null) — that's ChatTab's contract ("absent (null) =
 * single-transcript behavior", the run/event trail included); every other
 * tab's id IS the thread key that isolates its refinement conversation. A
 * stale active id falls back to the main tab, then the first supplied tab,
 * so the controlled strip always has a valid selection.
 */
export function useActiveChatThread(
  threads: ChatTab[] | undefined,
  activeThreadId: string | undefined
): { activeThread: ChatTab | null; feedThread: string | null } {
  return useMemo(() => {
    const activeThread =
      !threads || threads.length === 0
        ? null
        : (threads.find(t => t.id === activeThreadId) ?? threads.find(t => t.main) ?? threads[0] ?? null);

    const feedThread = activeThread ? (activeThread.main ? null : activeThread.id) : null;

    return { activeThread, feedThread };
  }, [threads, activeThreadId]);
}
