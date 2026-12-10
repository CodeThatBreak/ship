import { describe, expect, it } from 'vitest';

import { TASK_ISSUE_TYPE, type CanonicalTaskIssueType } from '@/constants/taskCanonical';
import type { FlowCtx } from '../runContext/types/flowContext';
import { BranchNamer } from './branchNamer';

const ctxFor = (canonicalIssueType: CanonicalTaskIssueType): FlowCtx =>
  ({
    flow: { id: 'flow_abcdef1234' },
    task: { key: 'DEMO-142', canonicalIssueType },
  }) as unknown as FlowCtx;

describe('BranchNamer — canonical issue-type prefix', () => {
  const namer = new BranchNamer();

  it('names feature branches for the feature-branch canonical issue types', () => {
    for (const issueType of [TASK_ISSUE_TYPE.STORY, TASK_ISSUE_TYPE.FEATURE, TASK_ISSUE_TYPE.TASK, TASK_ISSUE_TYPE.EPIC]) {
      expect(namer.builtInBranch(ctxFor(issueType))).toBe(`feature/demo-142-ef1234`);
    }
  });

  it('names bugfix branches for everything else — bug, subtask, unmapped', () => {
    for (const issueType of [TASK_ISSUE_TYPE.BUG, TASK_ISSUE_TYPE.SUBTASK, TASK_ISSUE_TYPE.UNKNOWN]) {
      expect(namer.builtInBranch(ctxFor(issueType))).toBe(`bugfix/demo-142-ef1234`);
    }
  });

  it('substitutes {prefix} from the canonical issue type in template patterns', () => {
    expect(namer.fromPattern(ctxFor(TASK_ISSUE_TYPE.STORY), '{prefix}/{slug}-{ticket}')).toBe(
      'feature/demo-142-DEMO-142'
    );
    expect(namer.fromPattern(ctxFor(TASK_ISSUE_TYPE.BUG), '{prefix}/{slug}')).toBe('bugfix/demo-142');
  });
});
