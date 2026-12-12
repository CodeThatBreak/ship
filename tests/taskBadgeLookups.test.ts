import { Bookmark, Bug, Check, CircleHelp, DiagramFlowVertical, Plus, Zap } from 'lucide-react';
import { describe, expect, it } from 'vitest';
import { badgeLabel } from '@/components/shared/pill/badgeLabel';
import { statusPillVariants } from '@/components/shared/task/components/status/constants/statusVariants';
import { TASK_TYPE_ICONS } from '@/components/shared/task/components/type/constants/taskTypeIcons';
import { taskTypeChipVariants, taskTypeTileVariants } from '@/components/shared/task/components/type/constants/taskTypeVariants';
import {
  priorityMeter,
  TASK_PRIORITY_BARS,
  TASK_PRIORITY_BAR_INACTIVE_FILL,
} from '@/components/shared/task/components/priority/constants/priorityMeter';
import { TASK_PRIORITY_CHIP_CLASS } from '@/components/shared/task/components/priority/constants/priorityChip';
import { TASK_ISSUE_TYPE, TASK_PRIORITY, TASK_PRIORITY_RANK, TASK_STATUS } from '@/constants/taskCanonical';
import { STATUS_VALUES } from '@/components/tasks/constants/tasks';

// Expected values are the task-badges design reference's dark-pair classes,
// tile tones and meter fills (the app is dark throughout) — keep them pinned.
describe('task canonical badge lookups', () => {
  it('styles every canonical status with the reference dark tint and variant', () => {
    expect(statusPillVariants({ status: TASK_STATUS.TODO })).toBe('bg-gray-800 text-gray-300');
    expect(statusPillVariants({ status: TASK_STATUS.IN_PROGRESS })).toBe('bg-blue-900 text-blue-200');
    expect(statusPillVariants({ status: TASK_STATUS.IN_REVIEW })).toBe('bg-purple-900 text-purple-200');
    expect(statusPillVariants({ status: TASK_STATUS.BLOCKED })).toBe('bg-red-900 text-red-200');
    expect(statusPillVariants({ status: TASK_STATUS.DONE })).toBe('bg-green-900 text-green-200');
    expect(statusPillVariants({ status: TASK_STATUS.CANCELLED })).toBe('bg-gray-800 text-gray-300');
    expect(statusPillVariants({ status: TASK_STATUS.UNKNOWN })).toBe('border-gray-500 text-gray-300');
  });

  it('drives the priority meter from TASK_PRIORITY_RANK so meter and sort agree', () => {
    expect(TASK_PRIORITY_BARS).toBe(5);
    expect(TASK_PRIORITY_BAR_INACTIVE_FILL).toBe('#52525b');
    expect(TASK_PRIORITY_CHIP_CLASS).toBe('bg-gray-800 text-gray-100');
    for (const priority of Object.values(TASK_PRIORITY)) {
      expect(priorityMeter(priority).active).toBe(TASK_PRIORITY_RANK[priority]);
    }
    expect(priorityMeter(TASK_PRIORITY.HIGHEST)).toMatchObject({ active: 5, activeFill: '#f87171' });
    expect(priorityMeter(TASK_PRIORITY.HIGH).activeFill).toBe('#fb923c');
    expect(priorityMeter(TASK_PRIORITY.MEDIUM).activeFill).toBe('#fbbf24');
    expect(priorityMeter(TASK_PRIORITY.LOW).activeFill).toBe('#38bdf8');
    expect(priorityMeter(TASK_PRIORITY.LOWEST).activeFill).toBe('#a1a1aa');
    expect(priorityMeter(TASK_PRIORITY.UNKNOWN).active).toBe(0);
  });

  it('gives every canonical issue type the reference dark tint, tile and icon', () => {
    expect(taskTypeChipVariants({ type: TASK_ISSUE_TYPE.BUG })).toBe('bg-red-900 text-gray-100');
    expect(taskTypeTileVariants({ type: TASK_ISSUE_TYPE.BUG })).toContain('bg-red-600');
    expect(TASK_TYPE_ICONS[TASK_ISSUE_TYPE.BUG]).toBe(Bug);
    expect(TASK_TYPE_ICONS[TASK_ISSUE_TYPE.FEATURE]).toBe(Plus);
    expect(taskTypeTileVariants({ type: TASK_ISSUE_TYPE.STORY })).toContain('bg-blue-600');
    expect(TASK_TYPE_ICONS[TASK_ISSUE_TYPE.STORY]).toBe(Bookmark);
    expect(taskTypeChipVariants({ type: TASK_ISSUE_TYPE.TASK })).toBe('bg-gray-800 text-gray-100');
    expect(taskTypeTileVariants({ type: TASK_ISSUE_TYPE.TASK })).toContain('bg-gray-600');
    expect(TASK_TYPE_ICONS[TASK_ISSUE_TYPE.TASK]).toBe(Check);
    expect(taskTypeChipVariants({ type: TASK_ISSUE_TYPE.EPIC })).toBe('bg-purple-900 text-gray-100');
    expect(taskTypeTileVariants({ type: TASK_ISSUE_TYPE.EPIC })).toContain('bg-purple-600');
    expect(TASK_TYPE_ICONS[TASK_ISSUE_TYPE.EPIC]).toBe(Zap);
    expect(taskTypeChipVariants({ type: TASK_ISSUE_TYPE.SUBTASK })).toBe('bg-teal-900 text-gray-100');
    expect(taskTypeTileVariants({ type: TASK_ISSUE_TYPE.SUBTASK })).toContain('bg-teal-600');
    expect(TASK_TYPE_ICONS[TASK_ISSUE_TYPE.SUBTASK]).toBe(DiagramFlowVertical);
    expect(TASK_TYPE_ICONS[TASK_ISSUE_TYPE.UNKNOWN]).toBe(CircleHelp);
  });

  it('derives the filter-bar status options from the canonical buckets', () => {
    expect(STATUS_VALUES).toEqual([
      { value: 'To Do', label: 'To Do' },
      { value: 'In Progress', label: 'In Progress' },
      { value: 'Done', label: 'Done' },
    ]);
  });

  it('trims badge labels and falls back on empty values', () => {
    expect(badgeLabel('  In Progress ', 'Unknown')).toBe('In Progress');
    expect(badgeLabel('   ', 'Unknown')).toBe('Unknown');
    expect(badgeLabel(undefined, 'Unknown')).toBe('Unknown');
  });
});
