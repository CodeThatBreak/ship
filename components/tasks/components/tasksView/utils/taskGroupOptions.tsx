'use client';
import { PriorityBadge } from '@/components/shared/task/components/priority/components/PriorityBadge';
import { StatusBadge } from '@/components/shared/task/components/status/components/StatusBadge';
import { TaskTypeBadge } from '@/components/shared/task/components/type/components/TaskTypeBadge';
import type { TableScreenGroupOption } from '@/components/shared/tableScreen/types';
import {
  TASK_ISSUE_TYPE,
  TASK_ISSUE_TYPE_LABELS,
  TASK_PRIORITY,
  TASK_PRIORITY_LABELS,
  TASK_PRIORITY_RANK,
  TASK_STATUS,
  TASK_STATUS_LABELS,
  type CanonicalTaskIssueType,
  type CanonicalTaskPriority,
  type CanonicalTaskStatus,
} from '@/constants/taskCanonical';
import { isCanonicalTaskIssueType, isCanonicalTaskPriority, isCanonicalTaskStatus } from '@/modules/taskMapping/utils';
import { TASK_GROUP_BY, TASK_GROUP_BY_LABEL } from '../constants/groupBy';
import type { TaskTableRow } from '../types';

/** Bucket order per canonical field: workflow order for status, highest-first
 *  for priority (`unknown` trails), declaration order for issue type. */
const STATUS_ORDER: readonly CanonicalTaskStatus[] = Object.values(TASK_STATUS);
const PRIORITY_ORDER: readonly CanonicalTaskPriority[] = Object.values(TASK_PRIORITY).sort(
  (a, b) => TASK_PRIORITY_RANK[b] - TASK_PRIORITY_RANK[a]
);
const ISSUE_TYPE_ORDER: readonly CanonicalTaskIssueType[] = Object.values(TASK_ISSUE_TYPE);

function compareByOrder(order: readonly string[]): (a: string, b: string) => number {
  const rank = new Map(order.map((value, index) => [value, index]));
  return (a, b) => (rank.get(a) ?? order.length) - (rank.get(b) ?? order.length);
}

/**
 * The tasks table's groupable fields — one per canonical value
 * (`canonicalStatus`, `canonicalPriority`, `canonicalIssueType`), so buckets
 * never depend on provider-verbatim labels. Each bucket header renders the
 * shared icon badge for its canonical value (status glyph, priority meter,
 * type tile) labelled with the canonical label, and `getAllKeys` is the
 * closed canonical vocabulary so "Show empty groups" can render every bucket.
 */
export const TASK_GROUP_OPTIONS: readonly TableScreenGroupOption<TaskTableRow>[] = [
  {
    id: TASK_GROUP_BY.STATUS,
    label: TASK_GROUP_BY_LABEL[TASK_GROUP_BY.STATUS],
    getKey: row => row.task.canonicalStatus,
    getLabel: key =>
      isCanonicalTaskStatus(key) ? (
        <StatusBadge status={TASK_STATUS_LABELS[key]} canonicalStatus={key} />
      ) : (
        key
      ),
    compareKeys: compareByOrder(STATUS_ORDER),
    getAllKeys: () => STATUS_ORDER,
  },
  {
    id: TASK_GROUP_BY.PRIORITY,
    label: TASK_GROUP_BY_LABEL[TASK_GROUP_BY.PRIORITY],
    getKey: row => row.task.canonicalPriority,
    getLabel: key =>
      isCanonicalTaskPriority(key) ? (
        <PriorityBadge priority={TASK_PRIORITY_LABELS[key]} canonicalPriority={key} />
      ) : (
        key
      ),
    compareKeys: compareByOrder(PRIORITY_ORDER),
    getAllKeys: () => PRIORITY_ORDER,
  },
  {
    id: TASK_GROUP_BY.ISSUE_TYPE,
    label: TASK_GROUP_BY_LABEL[TASK_GROUP_BY.ISSUE_TYPE],
    getKey: row => row.task.canonicalIssueType,
    getLabel: key =>
      isCanonicalTaskIssueType(key) ? (
        <TaskTypeBadge issueType={TASK_ISSUE_TYPE_LABELS[key]} canonicalIssueType={key} />
      ) : (
        key
      ),
    compareKeys: compareByOrder(ISSUE_TYPE_ORDER),
    getAllKeys: () => ISSUE_TYPE_ORDER,
  },
];
