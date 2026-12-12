import { describe, expect, expectTypeOf, it } from 'vitest';
import type { z } from 'zod';

import { TASK_ISSUE_TYPE, TASK_PRIORITY, TASK_STATUS } from '@/constants/taskCanonical';
import { TaskFieldMappingConfigSchema, TaskFieldMappingSchemaGuard } from '@/modules/taskMapping/schemas';
import {
  isCanonicalTaskIssueType,
  isCanonicalTaskPriority,
  isCanonicalTaskStatus,
  resolveCanonical,
  unmappedLabels,
} from '@/modules/taskMapping/utils';
import type { TaskFieldMappingConfig, TaskMappingRule } from '@/modules/taskMapping/types';

const statusRules: TaskMappingRule[] = [
  { pattern: 'qa', target: TASK_STATUS.IN_PROGRESS },
  { pattern: 'in', target: TASK_STATUS.TODO },
];

describe('resolveCanonical', () => {
  it('resolves the first matching rule (first-match-wins)', () => {
    expect(resolveCanonical('status', statusRules, 'In QA')).toBe(TASK_STATUS.IN_PROGRESS);
  });

  it('matches case-insensitively on substring', () => {
    expect(resolveCanonical('status', statusRules, 'READY FOR QA')).toBe(TASK_STATUS.IN_PROGRESS);
  });

  it('treats `|`-separated pattern parts as alternatives', () => {
    expect(
      resolveCanonical('status', [{ pattern: 'done|shipped', target: TASK_STATUS.DONE }], 'Shipped'),
    ).toBe(TASK_STATUS.DONE);
  });

  it('falls back to unknown when nothing matches', () => {
    expect(resolveCanonical('status', statusRules, 'Frozen')).toBe(TASK_STATUS.UNKNOWN);
  });

  it('resolves unknown for empty rules and empty labels', () => {
    expect(resolveCanonical('status', [], 'Done')).toBe(TASK_STATUS.UNKNOWN);
    expect(resolveCanonical('status', statusRules, '')).toBe(TASK_STATUS.UNKNOWN);
    expect(resolveCanonical('status', statusRules, '   ')).toBe(TASK_STATUS.UNKNOWN);
    expect(resolveCanonical('status', statusRules, null)).toBe(TASK_STATUS.UNKNOWN);
  });

  it('treats a target outside the closed canonical set as unknown', () => {
    expect(resolveCanonical('status', [{ pattern: 'qa', target: 'banana' }], 'QA')).toBe(TASK_STATUS.UNKNOWN);
  });

  it('resolves each field kind against its own vocabulary', () => {
    expect(resolveCanonical('priority', [{ pattern: 'crit', target: TASK_PRIORITY.HIGHEST }], 'Critical')).toBe(
      TASK_PRIORITY.HIGHEST,
    );
    expect(resolveCanonical('issueType', [{ pattern: 'defect', target: TASK_ISSUE_TYPE.BUG }], 'A defect')).toBe(
      TASK_ISSUE_TYPE.BUG,
    );
  });
});

describe('canonical type guards', () => {
  it('narrow plain strings to the canonical unions', () => {
    expect(isCanonicalTaskStatus(TASK_STATUS.DONE)).toBe(true);
    expect(isCanonicalTaskStatus('In QA')).toBe(false);
    expect(isCanonicalTaskPriority(TASK_PRIORITY.HIGHEST)).toBe(true);
    expect(isCanonicalTaskPriority('banana')).toBe(false);
    expect(isCanonicalTaskIssueType(TASK_ISSUE_TYPE.SUBTASK)).toBe(true);
    expect(isCanonicalTaskIssueType('Sub-task')).toBe(false);
  });
});

describe('unmappedLabels', () => {
  const tasks = [
    { status: 'In QA', priority: 'Highest', issueType: 'Bug' },
    { status: 'in qa', priority: 'Mystery', issueType: 'Story' },
    { status: 'Done', priority: null, issueType: undefined },
    { status: '   ', priority: 'Lowest', issueType: 'New Feature' },
  ];

  it('returns distinct labels that resolve to unknown, deduped case-insensitively', () => {
    expect(unmappedLabels(tasks, 'status', statusRules)).toEqual(['Done']);
    expect(unmappedLabels(tasks, 'priority', [])).toEqual(['Highest', 'Mystery', 'Lowest']);
  });

  it('skips mapped, empty and duplicate labels', () => {
    const priorityRules: TaskMappingRule[] = [
      { pattern: 'highest', target: TASK_PRIORITY.HIGHEST },
      { pattern: 'low', target: TASK_PRIORITY.LOW },
    ];
    expect(unmappedLabels(tasks, 'priority', priorityRules)).toEqual(['Mystery']);
    expect(unmappedLabels(tasks, 'issueType', [])).toEqual(['Bug', 'Story', 'New Feature']);
  });
});

describe('TaskFieldMappingConfigSchema', () => {
  const validConfig: TaskFieldMappingConfig = {
    status: [{ pattern: 'qa', target: TASK_STATUS.IN_PROGRESS }],
    priority: [{ pattern: 'critical', target: TASK_PRIORITY.HIGHEST }],
    issueType: [{ pattern: 'sub-task', target: TASK_ISSUE_TYPE.SUBTASK }],
  };

  it('accepts a valid config and trims patterns', () => {
    const parsed = TaskFieldMappingConfigSchema.parse({
      ...validConfig,
      status: [{ pattern: '  qa  ', target: TASK_STATUS.IN_PROGRESS }],
    });
    expect(parsed.status).toEqual([{ pattern: 'qa', target: TASK_STATUS.IN_PROGRESS }]);
  });

  it('rejects targets outside the kind’s closed canonical set', () => {
    const result = TaskFieldMappingConfigSchema.safeParse({
      ...validConfig,
      priority: [{ pattern: 'critical', target: 'banana' }],
    });
    expect(result.success).toBe(false);
  });

  it('rejects patterns that are blank after trimming or over 64 characters', () => {
    expect(
      TaskFieldMappingConfigSchema.safeParse({ ...validConfig, status: [{ pattern: '   ', target: TASK_STATUS.TODO }] })
        .success,
    ).toBe(false);
    expect(
      TaskFieldMappingConfigSchema.safeParse({
        ...validConfig,
        status: [{ pattern: 'x'.repeat(65), target: TASK_STATUS.TODO }],
      }).success,
    ).toBe(false);
    expect(
      TaskFieldMappingConfigSchema.safeParse({
        ...validConfig,
        status: [{ pattern: 'x'.repeat(64), target: TASK_STATUS.TODO }],
      }).success,
    ).toBe(true);
  });

  it('rejects more than 50 rules per field kind', () => {
    const manyRules = Array.from({ length: 50 }, (_, i) => ({ pattern: `p${i}`, target: TASK_STATUS.TODO }));
    expect(TaskFieldMappingConfigSchema.safeParse({ ...validConfig, status: manyRules }).success).toBe(true);
    expect(
      TaskFieldMappingConfigSchema.safeParse({ ...validConfig, status: [...manyRules, { pattern: 'p50', target: TASK_STATUS.TODO }] })
        .success,
    ).toBe(false);
  });

  it('stays assignable to the hand-authored config type', () => {
    expectTypeOf<TaskFieldMappingSchemaGuard>().toEqualTypeOf<true>();
    expectTypeOf<z.infer<typeof TaskFieldMappingConfigSchema>>().toExtend<TaskFieldMappingConfig>();
  });
});
