import { describe, expect, it } from 'vitest';

import { TASK_ISSUE_TYPE, type CanonicalTaskIssueType } from '@/constants/taskCanonical';
import type { FlowCtx } from './runContext/types/flowContext';
import { BranchNameGenerator } from './branchNameGenerator';

const ctxFor = (canonicalIssueType: CanonicalTaskIssueType): FlowCtx =>
  ({
    flow: { id: 'flow_abcdef1234' },
    task: { key: 'DEMO-142', canonicalIssueType },
  }) as unknown as FlowCtx;

describe('BranchNameGenerator — canonical issue-type prefix', () => {
  it('names feature branches for the feature-branch canonical issue types', () => {
    for (const issueType of [
      TASK_ISSUE_TYPE.STORY,
      TASK_ISSUE_TYPE.FEATURE,
      TASK_ISSUE_TYPE.TASK,
      TASK_ISSUE_TYPE.EPIC,
    ]) {
      expect(BranchNameGenerator.builtIn(ctxFor(issueType))).toBe(`feature/demo-142-ef1234`);
    }
  });

  it('names bugfix branches for everything else — bug, subtask, unmapped', () => {
    for (const issueType of [TASK_ISSUE_TYPE.BUG, TASK_ISSUE_TYPE.SUBTASK, TASK_ISSUE_TYPE.UNKNOWN]) {
      expect(BranchNameGenerator.builtIn(ctxFor(issueType))).toBe(`bugfix/demo-142-ef1234`);
    }
  });

  it('substitutes {prefix} from the canonical issue type in template patterns', () => {
    expect(BranchNameGenerator.fromPattern(ctxFor(TASK_ISSUE_TYPE.STORY), '{prefix}/{slug}-{ticket}')).toBe(
      'feature/demo-142-DEMO-142'
    );
    expect(BranchNameGenerator.fromPattern(ctxFor(TASK_ISSUE_TYPE.BUG), '{prefix}/{slug}')).toBe('bugfix/demo-142');
  });
});
