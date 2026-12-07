'use client';
import { useState } from 'react';
import { Check, CircleAlert, Clock, Copy, Loader2, MessageCircleQuestion, type LucideIcon } from 'lucide-react';
import type { FlowData, Node } from '@/types/flow';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { apiFetch } from '@/hooks/localApiToken';
import { isWaitingForInput } from '../../../utils/nodeWaitState';

type CopyState = 'idle' | 'loading' | 'copied' | 'error';

const INPUT_HOLD_COPY = 'The agent asked a question — reply in the chat to continue.';

const COPY_LABEL: Record<CopyState, string> = {
  idle: 'Copy curl example',
  loading: 'Copying…',
  copied: 'Copied',
  error: 'Copy failed — retry',
};

const COPY_ICON: Record<CopyState, LucideIcon> = {
  idle: Copy,
  loading: Loader2,
  copied: Check,
  error: CircleAlert,
};

/**
 * The waiting state (§6 node wait_for): the node is eligible but its event
 * source hasn't delivered yet. When the flow carries the node's inbound hook
 * (wait_for webhook), the banner shows the endpoint + secret and a copyable
 * curl example — what was delivered and what resumes the node is never
 * buried in run logs.
 */
export function WaitBanner({ flow, node }: { flow?: FlowData; node: Node }) {
  const [copyState, setCopyState] = useState<CopyState>('idle');
  const hook = (flow?.hooks ?? []).find(h => h.nodeKey === node.nodeKey);
  const hookPath = hook ? `/api/hooks/${hook.id}` : null;

  const loadSecret = async (): Promise<string> => {
    if (!hook) throw new Error('No webhook is available to copy.');
    const res = await apiFetch(`/api/hooks/${hook.id}/secret`);
    if (!res.ok) throw new Error('The webhook secret could not be loaded.');
    const body = (await res.json()) as { secret?: unknown };
    if (typeof body.secret !== 'string' || !body.secret) {
      throw new Error('The webhook secret is unavailable.');
    }
    return body.secret;
  };

  const copyCurl = async (): Promise<void> => {
    if (!hookPath || copyState === 'loading') return;
    setCopyState('loading');
    try {
      const secret = await loadSecret();
      if (!navigator.clipboard) throw new Error('Clipboard access is unavailable.');
      const url = `${window.location.origin}${hookPath}`;
      await navigator.clipboard.writeText(
        `curl -X POST ${url} -H "content-type: application/json" -H "webhook-id: demo-delivery-1" -H "webhook-timestamp: $(date +%s)" -H "x-devflow-secret: ${secret}" -d '{"ping":true}'`
      );
      setCopyState('copied');
    } catch {
      setCopyState('error');
    }
  };

  const CopyIcon = COPY_ICON[copyState];

  // the input hold is not an event wait: its notice points at the chat rail,
  // where the question and the reply live (agent-converse-input-wait §3.8)
  if (isWaitingForInput(node)) {
    return (
      <Alert className="mb-3.5">
        <MessageCircleQuestion size={16} className="shrink-0" />
        <span className="flex-1 text-[12.5px] text-muted-foreground">{INPUT_HOLD_COPY}</span>
      </Alert>
    );
  }

  return (
    <Alert className="mb-3.5">
      <Clock size={16} className="shrink-0" />
      <span className="flex-1 text-[12.5px] text-muted-foreground">
        Waiting for its event source — it resumes automatically on delivery.
        {hook && hookPath && (
          <>
            <br />
            POST to <code className="font-mono text-foreground">{hookPath}</code> · secret{' '}
            <code className="font-mono text-foreground">{hook.secret}</code>
          </>
        )}
      </span>
      {hook && hookPath && (
        <Button
          size="sm"
          variant="ghost"
          onClick={() => void copyCurl()}
          disabled={copyState === 'loading'}
          aria-live="polite"
        >
          <CopyIcon size={12} className={copyState === 'loading' ? 'animate-spin' : undefined} />
          {COPY_LABEL[copyState]}
        </Button>
      )}
    </Alert>
  );
}
