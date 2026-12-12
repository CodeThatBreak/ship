import { describe, expect, it } from 'vitest';

import { TASK_ISSUE_TYPE, TASK_PRIORITY, TASK_STATUS } from '@/constants/taskCanonical';
import type { TaskFieldMappingConfig } from '@/modules/taskMapping/types';
import { TaskFieldMapping } from './taskFieldMapping';

const qaInProgress: TaskFieldMappingConfig = {
  status: [{ pattern: 'qa', target: TASK_STATUS.IN_PROGRESS }],
  priority: [],
  issueType: [],
};

describe('TaskFieldMapping', () => {
  it('gives instance rules precedence over the Jira defaults', () => {
    const mapping = new TaskFieldMapping();
    expect(mapping.canonicalStatus('In QA', qaInProgress)).toBe(TASK_STATUS.IN_PROGRESS);
  });

  it('lets an instance rule override a default that would also match', () => {
    const doneIsInProgress: TaskFieldMappingConfig = {
      status: [{ pattern: 'done', target: TASK_STATUS.IN_PROGRESS }],
      priority: [],
      issueType: [],
    };
    const mapping = new TaskFieldMapping();
    expect(mapping.canonicalStatus('Done', doneIsInProgress)).toBe(TASK_STATUS.IN_PROGRESS);
    expect(mapping.canonicalStatus('Done')).toBe(TASK_STATUS.DONE);
  });

  it('falls through to the defaults when no instance rule matches', () => {
    const mapping = new TaskFieldMapping();
    expect(mapping.canonicalStatus('Done', qaInProgress)).toBe(TASK_STATUS.DONE);
    expect(mapping.canonicalPriority('Critical', qaInProgress)).toBe(TASK_PRIORITY.HIGHEST);
    expect(mapping.canonicalIssueType('Sub-task', qaInProgress)).toBe(TASK_ISSUE_TYPE.SUBTASK);
  });

  it('resolves unknown when neither instance rules nor defaults match', () => {
    const mapping = new TaskFieldMapping();
    expect(mapping.canonicalStatus('Whatever', qaInProgress)).toBe(TASK_STATUS.UNKNOWN);
    expect(mapping.canonicalPriority('Whatever', qaInProgress)).toBe(TASK_PRIORITY.UNKNOWN);
    expect(mapping.canonicalIssueType('Whatever', qaInProgress)).toBe(TASK_ISSUE_TYPE.UNKNOWN);
    expect(mapping.canonicalStatus(null)).toBe(TASK_STATUS.UNKNOWN);
    expect(mapping.canonicalPriority('')).toBe(TASK_PRIORITY.UNKNOWN);
    expect(mapping.canonicalIssueType(undefined)).toBe(TASK_ISSUE_TYPE.UNKNOWN);
  });
});
