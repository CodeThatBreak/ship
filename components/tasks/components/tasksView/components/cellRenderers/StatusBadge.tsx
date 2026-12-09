'use client';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';
import { badgeLabel, statusBadgeClass, TASK_BADGE_BASE } from '../../../../constants/tasks';

/** Status pill: tinted by status family, with a dot carrying the same color. */
export const StatusBadge = ({ status }: { status: string }) => {
  const label = badgeLabel(status, '');
  return (
    <Badge
      variant="outline"
      title={label || 'No status'}
      className={cn(TASK_BADGE_BASE, statusBadgeClass(label))}
    >
      {label && <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-current" />}
      {label || '—'}
    </Badge>
  );
};
