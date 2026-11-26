import { Skeleton } from '@/components/ui/skeleton';
import { InputGroup, InputGroupAddon } from '@/components/ui/input-group';

import ChatFeedSkeleton from './ChatFeedSkeleton';

/**
 * The chat rail's loading skeleton (AGENTS.md §2.8): mirrors the loaded
 * layout — the heading row (icon + title + caption), the optional tab strip,
 * the transcript feed and the composer with its model/send footer — same
 * paddings, same element count.
 */
export default function ChatPanelSkeleton({ showTabs = false }: { showTabs?: boolean }) {
  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* heading — icon + title + truncated caption */}
      <div className="shrink-0 flex items-center gap-2 pl-1 pr-4.5 pb-2.5">
        <Skeleton className="size-4 shrink-0 rounded-full" />
        <Skeleton className="h-3.5 w-10" />
        <Skeleton className="h-3 w-32" />
      </div>

      {/* conversation tabs — only surfaces that supply threads render these */}
      {showTabs && (
        <div className="shrink-0 flex items-center gap-1.5 pl-1 pr-4.5 pb-2">
          <Skeleton className="h-6 w-20 rounded-full" />
          <Skeleton className="h-6 w-16 rounded-full" />
          <Skeleton className="h-6 w-24 rounded-full" />
        </div>
      )}

      <ChatFeedSkeleton />

      {/* composer — textarea block + the footer with the model pick and send */}
      <div className="shrink-0 pl-3 pr-6.5 pb-4 pt-2">
        <InputGroup>
          <div className="flex-1 py-3 px-0.5">
            <Skeleton className="h-4 w-2/3 mb-1.5" />
          </div>
          <InputGroupAddon align="block-end">
            <Skeleton className="h-8 w-28 rounded-md" />
            <span className="flex-1" />
            <Skeleton className="h-8 w-20 rounded-md" />
          </InputGroupAddon>
        </InputGroup>
      </div>
    </div>
  );
}
