'use client';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';
import { badgeLabel, issueTypeStyle, TASK_BADGE_BASE } from '../../../../constants/tasks';

/** Issue-type pill: the type's icon plus its label, tinted per type family. */
export const TypeBadge = ({ issueType }: { issueType: string }) => {
  const label = badgeLabel(issueType, 'Task');
  const { Icon, className } = issueTypeStyle(label);
  return (
    <Badge variant="outline" title={label} className={cn(TASK_BADGE_BASE, className)}>
      <Icon aria-hidden="true" />
      {label}
    </Badge>
  );
};
