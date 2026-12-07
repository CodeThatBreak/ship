import { CircleAlertIcon, ClockIcon } from 'lucide-react';

import { SKIPPED_DUPLICATE_TRIGGER_COPY } from '@/constants/api';

/**
 * The send feedback line above the composer. A skipped duplicate trigger
 * (step 06) is not a failure — the node is already running, so the send's
 * skip surfaces muted, not destructive.
 */
export default function ChatSendStatus({
  skipped,
  failureMessage,
}: {
  skipped: boolean;
  failureMessage?: string | null;
}) {
  if (skipped) {
    return (
      <p className="flex shrink-0 items-center gap-1.5 px-4 pb-1 text-[11px] text-muted-foreground">
        <ClockIcon className="size-3 shrink-0" />
        {SKIPPED_DUPLICATE_TRIGGER_COPY}
      </p>
    );
  }

  if (!failureMessage) return null;

  return (
    <p role="alert" className="flex shrink-0 items-center gap-1.5 px-4 pb-1 text-[11px] text-destructive">
      <CircleAlertIcon className="size-3 shrink-0" />
      {failureMessage}
    </p>
  );
}
