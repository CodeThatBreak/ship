import type { FlowHeaderProps } from './types/flowHeader';
import FlowHeaderNavigation from './components/FlowHeaderNavigation';
import FlowHeaderPullRequest from './components/FlowHeaderPullRequest';
import FlowHeaderRunActions from './components/FlowHeaderRunActions';
import FlowHeaderRunMetadata from './components/FlowHeaderRunMetadata';
import FlowHeaderStatusBadge from './components/FlowHeaderStatusBadge';
import FlowHeaderTaskIdentity from './components/FlowHeaderTaskIdentity';
import FlowHeaderNotificationBell from './components/FlowHeaderNotificationBell';

/** Task identity first; quiet run metadata and one primary external action below. */
export default function FlowHeader({ flow, onStopRun, stopPending }: FlowHeaderProps) {
  return (
    <header className="flex h-16 shrink-0 items-center gap-3 border-b border-border bg-background px-3 sm:gap-4 sm:pl-6 sm:pr-4">
      <div className="grid min-w-0 flex-1 grid-cols-[2rem_minmax(0,1fr)] items-center gap-y-1">
        <FlowHeaderNavigation />
        <FlowHeaderTaskIdentity flow={flow} />
      </div>

      <div className="flex shrink-0 items-center gap-3 sm:gap-4">
        <div className="flex items-center gap-2">
          <FlowHeaderStatusBadge status={flow.status} />
          <FlowHeaderRunActions flow={flow} onStopRun={onStopRun} stopPending={stopPending} />
          <FlowHeaderNotificationBell />
        </div>

        <FlowHeaderRunMetadata flow={flow} />
        <FlowHeaderPullRequest flow={flow} />
      </div>
    </header>
  );
}
