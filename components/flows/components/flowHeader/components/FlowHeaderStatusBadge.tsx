import { Badge } from '@/components/ui/badge';
import { FLOW_STATUS } from '@/constants/flow';
import { cn } from '@/lib/utils';
import {
  DEFAULT_FLOW_STATUS_BADGE_CLASS,
  FLOW_HEADER_CLASSES,
  FLOW_HEADER_LIVE_STATUSES,
  FLOW_HEADER_STATUS_SEPARATOR,
  FLOW_HEADER_TEXT,
  FLOW_STATUS_BADGE_CLASS,
} from '../constants/flowHeader';
import type { FlowHeaderStatusBadgeProps } from '../types/flowHeader';
import { RUN_STATUS_LABEL } from '../../../constants/runOverview';

export default function FlowHeaderStatusBadge({ status }: FlowHeaderStatusBadgeProps) {
  const statusLabel = RUN_STATUS_LABEL[status] ?? status.replaceAll(FLOW_HEADER_STATUS_SEPARATOR, ' ');
  const runLabel =
    status === FLOW_STATUS.ACTIVE
      ? FLOW_HEADER_TEXT.ACTIVE_RUN
      : statusLabel.charAt(0).toUpperCase() + statusLabel.slice(1);
  const statusClass = FLOW_STATUS_BADGE_CLASS[status] ?? DEFAULT_FLOW_STATUS_BADGE_CLASS;
  const isLive = FLOW_HEADER_LIVE_STATUSES.some(liveStatus => liveStatus === status);

  return (
    <Badge
      role="status"
      aria-label={FLOW_HEADER_TEXT.flowStatus(statusLabel)}
      variant="outline"
      className={cn(FLOW_HEADER_CLASSES.FLOW_STATUS_BADGE, statusClass)}
    >
      <span
        aria-hidden="true"
        className={cn(FLOW_HEADER_CLASSES.STATUS_DOT, isLive && FLOW_HEADER_CLASSES.STATUS_DOT_LIVE)}
      />
      <span className="truncate">{runLabel}</span>
    </Badge>
  );
}
