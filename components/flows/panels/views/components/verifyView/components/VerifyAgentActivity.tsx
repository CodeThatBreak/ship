'use client';
import { Activity } from 'lucide-react';
import { EmptyHint } from '@/components/shared/EmptyHint';
import { ScrollArea } from '@/components/ui/scroll-area';
import type { FeedEvent } from '@/components/chat/timeline';
import { agentActivityOf } from '../utils/verifyRun';

const timeOf = (iso: string): string => {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleTimeString();
};

/** The verification/fix agents' observable activity (tool calls + run
 *  lifecycle) — observation only, scoped to this node. Command mode renders
 *  nothing (there is no agent). */
export function VerifyAgentActivity({ nodeEvents }: { nodeEvents: FeedEvent[] }) {
  const activity = agentActivityOf(nodeEvents);
  if (activity.length === 0) {
    return <EmptyHint icon={Activity}>The agent has not logged activity yet.</EmptyHint>;
  }
  return (
    <ScrollArea className="max-h-[220px]">
      <ul className="m-0 p-0 list-none">
        {activity.map(e => (
          <li key={e.id} className="flex items-baseline gap-2 py-1 px-1 text-[12px] border-b border-border/40 last:border-b-0">
            <span className="text-muted-foreground/70 font-mono text-[11px] shrink-0">{timeOf(e.createdAt)}</span>
            <span className="min-w-0 break-words text-foreground/85">
              {e.type === 'tool' ? <span className="text-muted-foreground font-mono text-[11px] me-1">tool</span> : null}
              {e.message}
            </span>
          </li>
        ))}
      </ul>
    </ScrollArea>
  );
}
