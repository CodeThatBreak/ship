import { describe, expect, it } from 'vitest';
import { flattenTaskRows } from '@/components/tasks/components/tasksView/utils/taskRows';
import type { LiveTask } from '@/types/tasks';

const task = (key: string, parentKey = ''): LiveTask => ({
  type: 'jira',
  id: key,
  key,
  summary: key,
  description: '',
  status: 'To Do',
  issueType: 'Task',
  priority: 'Medium',
  canonicalStatus: 'todo',
  canonicalPriority: 'medium',
  canonicalIssueType: 'task',
  externalUrl: '',
  parentKey,
  fields: {},
  raw: {},
});

describe('flattenTaskRows', () => {
  it('renders parents before children with increasing depth', () => {
    const rows = flattenTaskRows([task('CHILD', 'PARENT'), task('PARENT'), task('GRAND', 'CHILD')]);
    expect(rows.map(row => [row.task.key, row.depth])).toEqual([
      ['PARENT', 0],
      ['CHILD', 1],
      ['GRAND', 2],
    ]);
  });

  it('keeps an orphan child top-level', () => {
    const rows = flattenTaskRows([task('ORPHAN', 'MISSING')]);
    expect(rows).toEqual([{ task: task('ORPHAN', 'MISSING'), depth: 0, hasChildren: false }]);
  });

  it('marks parents and hides their descendants when collapsed', () => {
    const tasks = [task('PARENT'), task('CHILD', 'PARENT'), task('GRAND', 'CHILD')];

    const expanded = flattenTaskRows(tasks);
    expect(expanded[0].hasChildren).toBe(true);

    const collapsed = flattenTaskRows(tasks, new Set(['PARENT']));
    expect(collapsed.map(row => row.task.key)).toEqual(['PARENT']);
    expect(collapsed[0].hasChildren).toBe(true);
  });

  it('renders each task once even on a parent cycle', () => {
    const rows = flattenTaskRows([task('A', 'B'), task('B', 'A')]);
    expect(rows.map(row => row.task.key).sort()).toEqual(['A', 'B']);
  });
});
