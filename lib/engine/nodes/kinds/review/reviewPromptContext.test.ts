import { describe, expect, it } from 'vitest';

import { TASK_PROMPT_VAR_NAMES } from '../../../prompts/vars/promptVars';
import { DEFAULT_PROMPT_TEMPLATES } from '../../../prompts/promptDefaults';
import { FlowContextHelper } from '../../shared/runContext/flowContextHelper';
import type { FlowCtx } from '../../shared/runContext/types/flowContext';
import { buildReviewPromptVars, previewReviewPrompt, reviewDevMessage } from './reviewPromptContext';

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
    canonicalStatus: 'todo',
    canonicalIssueType: 'bug',
    canonicalPriority: 'high',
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
  it('supplies every task var alongside the developer focus, the diff and the base ref', () => {
    const vars = buildReviewPromptVars(ctx, new FlowContextHelper(), {
      devMessage: reviewDevMessage('check auth'),
      diff: 'DIFF-BLOCK',
      baseRef: 'main',
    });

    for (const name of TASK_PROMPT_VAR_NAMES) {
      expect(vars[name], name).toBeTypeOf('string');
      expect(vars[name], name).not.toBe('');
    }
    expect(vars['dev.message']).toContain('check auth');
    expect(vars['mr.diff']).toBe('DIFF-BLOCK');
    expect(vars['mr.baseRef']).toBe('main');
  });
});

/**
 * The preview evaluates the exclusion knob exactly like the run does
 * (run-data-selection.md §3.5 / RD5): with a block excluded the preview shows
 * the block absent and its authored `notice` in `warnings` — never in the
 * prompt itself.
 */
describe('previewReviewPrompt — the excluded-data state rides the preview (RD5)', () => {
  const diffNotice = DEFAULT_PROMPT_TEMPLATES['review']?.internalBlocks.find(b => b.id === 'diff')?.notice ?? '';

  it('included: the diff block rides with no warnings', () => {
    const asm = previewReviewPrompt(ctx, new FlowContextHelper(), {}, { body: null });
    expect(asm.blocks.some(b => b.text.startsWith('Diff:'))).toBe(true);
    expect(asm.warnings).toEqual([]);
  });

  it('excluded: the diff block is absent and its notice is in warnings — never in the prompt', () => {
    const asm = previewReviewPrompt(ctx, new FlowContextHelper(), {}, {
      body: null,
      config: { excluded_data_blocks: ['diff'] },
    });
    expect(asm.blocks.some(b => b.text.startsWith('Diff:'))).toBe(false);
    expect(asm.warnings).toEqual([diffNotice]);
    expect(asm.final).not.toContain(diffNotice);
  });
});
