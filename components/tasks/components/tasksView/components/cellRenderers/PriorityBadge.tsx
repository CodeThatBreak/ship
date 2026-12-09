'use client';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';
import { badgeLabel, priorityStyle, TASK_BADGE_BASE } from '../../../../constants/tasks';

/** Priority pill with a meter icon (high / medium / low / unknown). */
export const PriorityBadge = ({ priority }: { priority: string }) => {
  const label = badgeLabel(priority, '');
  const { Icon, className } = priorityStyle(label);
  return (
    <Badge variant="outline" title={label || 'No priority'} className={cn(TASK_BADGE_BASE, className)}>
      {label && <Icon aria-hidden="true" />}
      {label || '—'}
    </Badge>
  );
};
