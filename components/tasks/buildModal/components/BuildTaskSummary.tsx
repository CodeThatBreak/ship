import type { LiveTask } from '@/types/tasks';
import { PriorityBadge } from '../../components/tasksView/components/cellRenderers/PriorityBadge';
import { StatusBadge } from '../../components/tasksView/components/cellRenderers/StatusBadge';
import { TypeBadge } from '../../components/tasksView/components/cellRenderers/TypeBadge';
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
        <TypeBadge issueType={task.issueType} canonicalIssueType={task.canonicalIssueType} />
      </div>
    </div>
  );
}
