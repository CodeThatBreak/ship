import { Circle, CircleCheck, CircleDashed, LayoutGrid, SquareCheckBig } from 'lucide-react';
import { describe, expect, it } from 'vitest';
import { TASK_ISSUE_TYPE, TASK_PRIORITY, TASK_PRIORITY_RANK, TASK_STATUS } from '@/constants/taskCanonical';
import {
  badgeLabel,
  priorityMeter,
  STATUS_VALUES,
  TASK_ISSUE_TYPE_TAG,
  TASK_PRIORITY_BARS,
  TASK_STATUS_PILL,
  taskToneClass,
} from '@/components/tasks/constants/tasks';

describe('task canonical badge lookups', () => {
  it('styles every canonical status, with outline variants for todo/unknown', () => {
    expect(TASK_STATUS_PILL[TASK_STATUS.TODO]).toMatchObject({ variant: 'outline', Icon: Circle });
    expect(TASK_STATUS_PILL[TASK_STATUS.UNKNOWN]).toMatchObject({ variant: 'dashed', Icon: CircleDashed });
    expect(TASK_STATUS_PILL[TASK_STATUS.DONE]).toMatchObject({
      variant: 'tinted',
      className: taskToneClass('success'),
      Icon: CircleCheck,
    });
    expect(TASK_STATUS_PILL[TASK_STATUS.IN_PROGRESS].className).toContain('info');
    expect(TASK_STATUS_PILL[TASK_STATUS.BLOCKED].className).toContain('destructive');
    expect(TASK_STATUS_PILL[TASK_STATUS.CANCELLED].className).toContain('zinc');
    expect(TASK_STATUS_PILL[TASK_STATUS.IN_REVIEW].className).toContain('violet');
  });

  it('drives the priority meter from TASK_PRIORITY_RANK so meter and sort agree', () => {
    expect(TASK_PRIORITY_BARS).toBe(5);
    for (const priority of Object.values(TASK_PRIORITY)) {
      expect(priorityMeter(priority).active).toBe(TASK_PRIORITY_RANK[priority]);
    }
    expect(priorityMeter(TASK_PRIORITY.HIGHEST)).toMatchObject({ active: 5, activeClassName: 'bg-destructive' });
    expect(priorityMeter(TASK_PRIORITY.MEDIUM).activeClassName).toBe('bg-warning');
    expect(priorityMeter(TASK_PRIORITY.LOWEST).activeClassName).toBe('bg-info');
    expect(priorityMeter(TASK_PRIORITY.UNKNOWN).active).toBe(0);
  });

  it('gives every canonical issue type a chip tone and a tile', () => {
    expect(TASK_ISSUE_TYPE_TAG[TASK_ISSUE_TYPE.BUG].chipClassName).toContain('destructive');
    expect(TASK_ISSUE_TYPE_TAG[TASK_ISSUE_TYPE.SUBTASK]).toMatchObject({
      chipClassName: taskToneClass('teal'),
      tileClassName: 'bg-teal-500',
      TileIcon: LayoutGrid,
    });
    expect(TASK_ISSUE_TYPE_TAG[TASK_ISSUE_TYPE.TASK].TileIcon).toBe(SquareCheckBig);
    expect(TASK_ISSUE_TYPE_TAG[TASK_ISSUE_TYPE.UNKNOWN].chipClassName).toContain('zinc');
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