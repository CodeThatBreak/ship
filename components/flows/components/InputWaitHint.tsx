'use client';
import { MessageCircleQuestion } from 'lucide-react';
import type { Node } from '@/types/flow';
import { isWaitingForInput } from '../utils/nodeWaitState';

const HINT_COPY = 'The agent is waiting for your reply';
const HINT_LABEL = 'Agent waiting for your reply';

/**
 * The input hold's composer hint (agent-converse-input-wait §3.8): while the
 * node is `waiting` with an `input_request` question artifact, it renders in
 * the composer's caption slot (the row ChatPanel already uses for advisory
 * copy, directly above the input). Visual-only — it never gates the send,
 * which is already open (busy is running-only). Renders nothing otherwise,
 * so the caption row stays hidden when there is nothing to say.
 */
export const InputWaitHint = ({ node }: { node: Node }) => {
  if (!isWaitingForInput(node)) {
    return null;
  }

  return (
    <div role="note" aria-label={HINT_LABEL} className="min-w-0 flex-1 text-[11px] leading-snug">
      <p className="flex items-center gap-1.5 font-medium text-warning">
        <MessageCircleQuestion className="size-3 shrink-0" aria-hidden />
        {HINT_COPY}
      </p>
    </div>
  );
};