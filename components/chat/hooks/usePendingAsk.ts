'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { ChatMessage } from '@/hooks/useFlowChat';
import { CHAT_TURN } from '@/constants/chat';

/**
 * The "an ask is being answered" state for the feed's typing row.
 *
 * A refine turn is covered by the node's `running` status; an ask claims
 * nothing, so the node stays idle and the feed has no signal to show that a
 * reply is on its way. This tracks it locally: an ask marks itself in flight,
 * and the first assistant message after it clears the mark.
 *
 * Deliberately client-side rather than a persisted message field — the turn
 * kind is a composer choice, and the transcript does not need it (an ask's
 * reply is just an assistant message). Nothing here survives a reload, which
 * matches the lifetime of the question it describes: the polled transcript
 * carries the answer itself.
 */
export function usePendingAsk(messages: ChatMessage[] | undefined): {
  /** record an ask send so the feed can show its typing row */
  markAsk: (turn: string) => void;
  /** true while a marked ask has not been answered */
  awaitingAsk: boolean;
} {
  const [pending, setPending] = useState(false);
  // the assistant-message count when the ask was sent: the reply is the next
  // one, so a strictly larger count means it landed
  const baseline = useRef<number | null>(null);

  const assistantCount = (messages ?? []).filter(m => m.role === 'assistant').length;

  useEffect(() => {
    if (baseline.current == null) return;
    if (assistantCount > baseline.current) {
      baseline.current = null;
      setPending(false);
    }
  }, [assistantCount]);

  const markAsk = useCallback(
    (turn: string) => {
      if (turn !== CHAT_TURN.ASK) return;
      baseline.current = (messages ?? []).filter(m => m.role === 'assistant').length;
      setPending(true);
    },
    [messages]
  );

  return { markAsk, awaitingAsk: pending };
}
