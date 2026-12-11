import type { LiveTask } from '@/types/tasks';
import { PriorityBadge } from '@/components/shared/task/components/priority/components/PriorityBadge';
import { TaskTypeBadge } from '@/components/shared/task/components/type/components/TaskTypeBadge';
import { StatusBadge } from '@/components/shared/task/components/status/components/StatusBadge';
import { TypeChip } from './TypeChip';

/** Compact task context for the build form: key link, summary, then the soft pills. */
export function BuildTaskSummary({ task }: { task: LiveTask }) {
  return (
    <div aria-label="Selected task" className="grid gap-2.5">
      <div className="flex items-center justify-between gap-3">
        <TypeChip task={task} />
        {task.priority && <PriorityBadge priority={task.priority} canonicalPriority={task.canonicalPriority} />}
      </div>
      <p className="m-0 text-[14px] font-semibold text-foreground">{task.summary}</p>
      <div className="flex flex-wrap items-center gap-2">
        <StatusBadge status={task.status} canonicalStatus={task.canonicalStatus} />
        <TaskTypeBadge issueType={task.issueType} canonicalIssueType={task.canonicalIssueType} />
      </div>
    </div>
  );
}
