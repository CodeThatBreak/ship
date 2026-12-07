import type { ReactNode } from 'react';

import { ControlledTabs } from '@/components/shared/ControlledTabs';
import { TabsContent } from '@/components/ui/tabs';
import type { ChatTab } from '../../types/chat';

/**
 * The feed's frame: the controlled thread strip when the feature supplies
 * threads (each tab owning its empty-state copy), else the plain single
 * transcript. `children` is the one chat feed, rendered only inside the
 * active tab so a switch remounts it.
 */
export default function ChatPanelThreads({
  threads,
  activeThread,
  onThreadChange,
  children,
}: {
  threads?: ChatTab[];
  activeThread: ChatTab | null;
  onThreadChange: (threadId: string) => void;
  children: ReactNode;
}) {
  if (threads && threads.length > 0 && activeThread) {
    return (
      <ControlledTabs
        items={threads.map(thread => ({ value: thread.id, label: thread.label }))}
        value={activeThread.id}
        onValueChange={onThreadChange}
        ariaLabel="Conversation tabs"
        className="flex min-h-0 flex-1 flex-col gap-0"
        listClassName="mx-1 mr-4.5 mb-2"
      >
        {threads.map(thread => (
          <TabsContent key={thread.id} value={thread.id} className="flex min-h-0 flex-1 flex-col">
            {thread.id === activeThread.id ? children : null}
          </TabsContent>
        ))}
      </ControlledTabs>
    );
  }

  return <div className="flex min-h-0 flex-1 flex-col">{children}</div>;
}
