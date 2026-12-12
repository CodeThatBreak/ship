// @vitest-environment jsdom

import '@/tests/setupDom';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { TASK_GROUP_BY } from '@/components/tasks/components/tasksView/constants/groupBy';
import { TASK_GROUP_OPTIONS } from '@/components/tasks/components/tasksView/utils/taskGroupOptions';
import { taskColumns } from '@/components/tasks/components/tasksView/utils/taskColumns';
import { buildGroupedNodes } from '@/components/shared/tableScreen/components/table/utils/groupRows';
import { TASK_ISSUE_TYPE, TASK_PRIORITY, TASK_STATUS } from '@/constants/taskCanonical';
import type { TaskTableRow } from '@/components/tasks/components/tasksView/types';
import type { LiveTask } from '@/types/tasks';

const task = (key: string, overrides: Partial<LiveTask> = {}): LiveTask => ({
  type: 'jira',
  id: key,
  key,
  summary: key,
  description: '',
  // Provider-verbatim labels deliberately disagree with the canonical values:
  // grouping and its headers must read only the canonical fields.
  status: 'Verbatim Status',
  issueType: 'Verbatim Type',
  priority: 'Verbatim Priority',
  canonicalStatus: TASK_STATUS.TODO,
  canonicalPriority: TASK_PRIORITY.MEDIUM,
  canonicalIssueType: TASK_ISSUE_TYPE.TASK,
  externalUrl: '',
  parentKey: '',
  fields: {},
  raw: {},
  ...overrides,
});

const row = (key: string, overrides: Partial<LiveTask> = {}): TaskTableRow => ({
  task: task(key, overrides),
  depth: 0,
  hasChildren: false,
});

const optionById = (id: string) => {
  const option = TASK_GROUP_OPTIONS.find(candidate => candidate.id === id);
  if (!option) throw new Error(`Missing group option ${id}`);
  return option;
};

describe('taskColumns widths', () => {
  it('gives every column an explicit width so collapsing groups cannot resize them', () => {
    // The shared table is auto-layout: a width-less column sizes from its
    // widest visible cell, so hiding all rows (every group collapsed) would
    // shrink it to its header label. Explicit widths pin the proportions.
    const columns = taskColumns(() => {}, new Set());
    expect(columns.map(column => [column.id, column.width])).toEqual([
      ['id', 168],
      ['summary', 560],
      ['type', 152],
      ['status', 176],
      ['priority', 168],
      ['actions', 64],
    ]);
  });
});

describe('TASK_GROUP_OPTIONS', () => {
  it('offers one level per canonical field', () => {
    expect(TASK_GROUP_OPTIONS.map(option => option.id)).toEqual([
      TASK_GROUP_BY.STATUS,
      TASK_GROUP_BY.PRIORITY,
      TASK_GROUP_BY.ISSUE_TYPE,
    ]);
    expect(TASK_GROUP_OPTIONS.map(option => option.label)).toEqual(['Status', 'Priority', 'Type']);
  });

  it('buckets rows by the canonical values, never the verbatim labels', () => {
    const sample = row('DEMO-1');
    expect(optionById(TASK_GROUP_BY.STATUS).getKey(sample)).toBe(TASK_STATUS.TODO);
    expect(optionById(TASK_GROUP_BY.PRIORITY).getKey(sample)).toBe(TASK_PRIORITY.MEDIUM);
    expect(optionById(TASK_GROUP_BY.ISSUE_TYPE).getKey(sample)).toBe(TASK_ISSUE_TYPE.TASK);
  });

  it('orders status buckets by workflow and priority buckets highest-first', () => {
    const status = optionById(TASK_GROUP_BY.STATUS);
    expect(status.compareKeys?.(TASK_STATUS.TODO, TASK_STATUS.DONE)).toBeLessThan(0);
    expect(status.compareKeys?.(TASK_STATUS.DONE, TASK_STATUS.TODO)).toBeGreaterThan(0);

    const priority = optionById(TASK_GROUP_BY.PRIORITY);
    expect(priority.compareKeys?.(TASK_PRIORITY.HIGHEST, TASK_PRIORITY.LOW)).toBeLessThan(0);
    expect(priority.compareKeys?.(TASK_PRIORITY.UNKNOWN, TASK_PRIORITY.LOWEST)).toBeGreaterThan(0);
  });

  it('exposes the full canonical vocabulary for "Show empty groups"', () => {
    expect(optionById(TASK_GROUP_BY.STATUS).getAllKeys?.()).toEqual(Object.values(TASK_STATUS));
    expect(optionById(TASK_GROUP_BY.PRIORITY).getAllKeys?.()).toContain(TASK_PRIORITY.UNKNOWN);
    expect(optionById(TASK_GROUP_BY.ISSUE_TYPE).getAllKeys?.()).toEqual(Object.values(TASK_ISSUE_TYPE));
  });

  it('renders the icon badge labelled with the canonical value as the status header', () => {
    const label = optionById(TASK_GROUP_BY.STATUS).getLabel?.(TASK_STATUS.IN_PROGRESS, []) ?? null;
    render(<>{label}</>);
    expect(screen.getByText('In progress')).toBeInTheDocument();
    expect(screen.getByTitle('In progress')).toBeInTheDocument();
    // The status glyph is the badge's leading icon.
    expect(screen.getByText('In progress').closest('span')?.querySelector('svg')).not.toBeNull();
    expect(screen.queryByText('Verbatim Status')).toBeNull();
  });

  it('renders the meter badge as the priority header', () => {
    const label = optionById(TASK_GROUP_BY.PRIORITY).getLabel?.(TASK_PRIORITY.HIGH, []) ?? null;
    const { container } = render(<>{label}</>);
    expect(screen.getByText('High')).toBeInTheDocument();
    expect(container.querySelectorAll('rect')).toHaveLength(5);
  });

  it('renders the type-tile badge as the issue-type header', () => {
    const label = optionById(TASK_GROUP_BY.ISSUE_TYPE).getLabel?.(TASK_ISSUE_TYPE.BUG, []) ?? null;
    const { container } = render(<>{label}</>);
    expect(screen.getByText('Bug')).toBeInTheDocument();
    expect(container.querySelector('span.bg-red-600')).not.toBeNull();
  });

  it('falls back to the raw key for a non-canonical bucket key', () => {
    const label = optionById(TASK_GROUP_BY.STATUS).getLabel?.('some-status', []) ?? null;
    render(<>{label}</>);
    expect(screen.getByText('some-status')).toBeInTheDocument();
  });

  it('nests canonical status over priority through buildGroupedNodes', () => {
    const rows = [
      row('DEMO-1', { canonicalStatus: TASK_STATUS.DONE, canonicalPriority: TASK_PRIORITY.LOW }),
      row('DEMO-2', { canonicalStatus: TASK_STATUS.TODO, canonicalPriority: TASK_PRIORITY.HIGHEST }),
      row('DEMO-3', { canonicalStatus: TASK_STATUS.TODO, canonicalPriority: TASK_PRIORITY.LOW }),
    ];
    const nodes = buildGroupedNodes(rows, [
      optionById(TASK_GROUP_BY.STATUS),
      optionById(TASK_GROUP_BY.PRIORITY),
    ]);

    const groupKeys = nodes.flatMap(node => (node.kind === 'group' ? [node.key] : []));
    expect(groupKeys).toEqual([
      TASK_STATUS.TODO,
      TASK_PRIORITY.HIGHEST,
      TASK_PRIORITY.LOW,
      TASK_STATUS.DONE,
      TASK_PRIORITY.LOW,
    ]);
    expect(nodes.flatMap(node => (node.kind === 'row' ? [node.row.task.key] : []))).toEqual([
      'DEMO-2',
      'DEMO-3',
      'DEMO-1',
    ]);
  });
});
