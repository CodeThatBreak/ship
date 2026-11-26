import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';
import {
  FLOW_HEADER_CLASSES,
  FLOW_HEADER_STATUS_TONE_CLASS,
  FLOW_HEADER_TEXT,
} from '../constants/flowHeader';
import type { FlowHeaderTaskIdentityProps } from '../types/flowHeader';

export default function FlowHeaderTaskIdentity({ flow }: FlowHeaderTaskIdentityProps) {
  const { task } = flow;
  const title = task.summary.trim() || flow.name;

  return (
    <>
      <div className="col-start-2 row-start-1 flex min-w-0 items-center gap-2.5 pl-2">
        {task.externalUrl ? (
          <a
            href={task.externalUrl}
            target="_blank"
            rel="noopener noreferrer"
            className={cn(FLOW_HEADER_CLASSES.TASK_KEY, FLOW_HEADER_CLASSES.TASK_KEY_LINK)}
            title={FLOW_HEADER_TEXT.openTaskInProvider(task.key)}
          >
            {task.key}
          </a>
        ) : (
          <span className={FLOW_HEADER_CLASSES.TASK_KEY}>{task.key}</span>
        )}

        {task.status && (
          <Badge
            variant="secondary"
            title={FLOW_HEADER_TEXT.ticketStatus(task.status)}
            className={cn(FLOW_HEADER_CLASSES.TASK_STATUS_BADGE, FLOW_HEADER_STATUS_TONE_CLASS.MUTED)}
          >
            <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-muted-foreground/70" />
            <span className="truncate">{task.status}</span>
          </Badge>
        )}
      </div>

      <h1
        title={title}
        className="col-span-2 row-start-2 min-w-0 truncate pl-2 text-[15px] font-semibold leading-5 tracking-[-0.01em] text-foreground"
      >
        {title}
      </h1>
    </>
  );
}
