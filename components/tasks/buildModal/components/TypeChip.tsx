'use client';
import { ExternalLink } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { LiveTask } from '@/types/tasks';
import { TaskTypeTile } from '@/components/shared/task/components/type/components/TaskTypeTile';
import { taskTypeChipVariants } from '@/components/shared/task/components/type/constants/taskTypeVariants';

/** The key chip in the Task column: deep link to the provider, type-tinted tag. */
export const TypeChip = ({ task, filled = true }: { task: LiveTask; filled?: boolean }) => (
  <a
    href={task.externalUrl}
    target="_blank"
    rel="noopener noreferrer"
    onClick={e => e.stopPropagation()}
    className={cn(
      'inline-flex shrink-0 items-center gap-1.5 rounded-[6px] py-0.5 pr-2 pl-1.5 text-xs font-semibold whitespace-nowrap transition-[filter] hover:brightness-95 focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:outline-none',
      taskTypeChipVariants({ type: task.canonicalIssueType }),
      filled ? undefined : 'bg-transparent'
    )}
    title={task.issueType || 'issue'}
  >
    <TaskTypeTile type={task.canonicalIssueType} />
    <span className="font-mono">{task.key}</span>
    <ExternalLink size={10} className="opacity-60" />
  </a>
);