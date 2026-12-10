import { describe, expect, it } from 'vitest';

import { TASK_ISSUE_TYPE, TASK_PRIORITY, TASK_STATUS } from '@/constants/taskCanonical';
import { TaskFieldMappingConfigSchema } from '@/modules/taskMapping/schemas';
import { resolveCanonical } from '@/modules/taskMapping/utils';
import { JIRA_DEFAULT_FIELD_MAPPINGS } from './jiraDefaultRules';

describe('JIRA_DEFAULT_FIELD_MAPPINGS', () => {
  it('classifies standard Jira status labels', () => {
    expect(resolveCanonical('status', JIRA_DEFAULT_FIELD_MAPPINGS.status, 'Done')).toBe(TASK_STATUS.DONE);
    expect(resolveCanonical('status', JIRA_DEFAULT_FIELD_MAPPINGS.status, 'Merged')).toBe(TASK_STATUS.DONE);
    expect(resolveCanonical('status', JIRA_DEFAULT_FIELD_MAPPINGS.status, 'In Progress')).toBe(
      TASK_STATUS.IN_PROGRESS,
    );
    expect(resolveCanonical('status', JIRA_DEFAULT_FIELD_MAPPINGS.status, 'Backlog')).toBe(TASK_STATUS.TODO);
  });

  it('leaves non-standard labels unknown so instance rules can override', () => {
    expect(resolveCanonical('status', JIRA_DEFAULT_FIELD_MAPPINGS.status, 'In QA')).toBe(TASK_STATUS.UNKNOWN);
  });

  it('orders priority rules so the longest label wins ("lowest" before "low")', () => {
    expect(resolveCanonical('priority', JIRA_DEFAULT_FIELD_MAPPINGS.priority, 'Highest')).toBe(
      TASK_PRIORITY.HIGHEST,
    );
    expect(resolveCanonical('priority', JIRA_DEFAULT_FIELD_MAPPINGS.priority, 'Lowest')).toBe(TASK_PRIORITY.LOWEST);
    expect(resolveCanonical('priority', JIRA_DEFAULT_FIELD_MAPPINGS.priority, 'Low')).toBe(TASK_PRIORITY.LOW);
    expect(resolveCanonical('priority', JIRA_DEFAULT_FIELD_MAPPINGS.priority, 'Critical')).toBe(
      TASK_PRIORITY.HIGHEST,
    );
  });

  it('orders issue-type rules so "sub-task" beats the bare "task" pattern', () => {
    expect(resolveCanonical('issueType', JIRA_DEFAULT_FIELD_MAPPINGS.issueType, 'Sub-task')).toBe(
      TASK_ISSUE_TYPE.SUBTASK,
    );
    expect(resolveCanonical('issueType', JIRA_DEFAULT_FIELD_MAPPINGS.issueType, 'New Feature')).toBe(
      TASK_ISSUE_TYPE.FEATURE,
    );
    expect(resolveCanonical('issueType', JIRA_DEFAULT_FIELD_MAPPINGS.issueType, 'Story')).toBe(
      TASK_ISSUE_TYPE.STORY,
    );
    expect(resolveCanonical('issueType', JIRA_DEFAULT_FIELD_MAPPINGS.issueType, 'Task')).toBe(TASK_ISSUE_TYPE.TASK);
  });

  it('stays schema-valid', () => {
    expect(TaskFieldMappingConfigSchema.safeParse(JIRA_DEFAULT_FIELD_MAPPINGS).success).toBe(true);
  });
});
