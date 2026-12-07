import { MessageCircleDashedIcon } from 'lucide-react';

import type { NodeUiCapabilities } from '@/types/nodeCapabilities';
import type { ChatTab } from '../../types/chat';

/**
 * The chat rail's heading row: icon, title and a caption. A configured panel
 * title replaces the generic agent label, and a thread strip's active tab
 * label wins over both.
 */
export default function ChatPanelHeader({
  threads,
  activeThread,
  capabilities,
  nodeLabel,
}: {
  threads?: ChatTab[];
  activeThread: ChatTab | null;
  capabilities?: NodeUiCapabilities | null;
  nodeLabel: string;
}) {
  return (
    <div className="flex shrink-0 items-center gap-2 pb-2.5 pl-1 pr-4.5">
      <MessageCircleDashedIcon className="size-4 shrink-0 text-muted-foreground" />
      <h2 className="m-0 text-[13.5px] font-semibold leading-none">Chat</h2>
      <span className="truncate text-[11px] text-muted-foreground">
        {threads && activeThread ? activeThread.label : (capabilities?.panelTitle ?? `${nodeLabel} agent`)}
      </span>
    </div>
  );
}
