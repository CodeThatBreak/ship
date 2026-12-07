import { describe, expect, it } from 'vitest';

import { TASK_PROMPT_VAR_NAMES } from '../../../prompts/vars/promptVars';
import { FlowContextHelper } from '../../shared/runContext/flowContextHelper';
import type { FlowCtx } from '../../shared/nodeSharedExports';
import { buildReviewPromptVars, reviewDevMessage } from './reviewPromptContext';

const ctx = {
  flow: { id: 'flw_review_test' },
  task: {
    id: 'task_review_test',
    type: 'generic',
    key: 'R-1',
    summary: 'review prompt test',
    description: 'a review task description',
    status: 'open',
    issueType: 'bug',
    priority: 'P1',
    repoUrl: 'https://git.example.com/repo.git',
    fields: {},
  },
} as unknown as FlowCtx;

/**
 * Review's run and preview both call {@link buildReviewPromptVars}, so this
 * one builder test gates presence for both paths: `PromptVars` keys are
 * optional, so `tsc` cannot catch a missing var.
 */
describe('buildReviewPromptVars — the full task vocabulary', () => {
  it('supplies every task var alongside the developer focus and the diff', () => {
    const vars = buildReviewPromptVars(ctx, new FlowContextHelper(), {
      devMessage: reviewDevMessage('check auth'),
      diff: 'DIFF-BLOCK',
    });

    for (const name of TASK_PROMPT_VAR_NAMES) {
      expect(vars[name], name).toBeTypeOf('string');
      expect(vars[name], name).not.toBe('');
    }
    expect(vars['dev.message']).toContain('check auth');
    expect(vars['mr.diff']).toBe('DIFF-BLOCK');
  });
});
