/**
 * Run-data selection (run-data-selection.md §3.2): the `excluded_data_blocks`
 * mechanism and the declarative gates inside `PromptLibrary.assemblePrompt`.
 *
 * - Empty/absent config is additive: no template's bytes change.
 * - An exclusion drops the block BEFORE rendering (its vars are never
 *   touched) and pushes its `notice` onto `assembly.warnings` — never into
 *   the prompt itself.
 * - Exclusion applies on every path that renders blocks (default body and
 *   custom `prompt_body` Path 2 alike); a body referencing the excluded
 *   block's var renders it exactly once (relocation, no double-inclusion).
 * - Gates are evaluated through the `blockGates` util (synthetic — no
 *   shipped template authors a gate yet, per D4).
 */
import { describe, expect, it } from 'vitest';
import { prompts } from './promptLibrary';
import { DEFAULT_PROMPT_TEMPLATES, type PromptTemplate } from './promptDefaults';
import { PromptVarError } from './vars/promptVarError';
import { PROMPT_VARS, type PromptVars } from './vars/promptVars';
import { GATE_INVALID, gatePasses, invalidGateWarning } from './promptLibrary/utils/blockGates';

const REVIEW_VARS: PromptVars = {
  'task.key': 'T-1',
  'task.type': 'bug',
  'task.summary': 'SUMMARY-BLOCK',
  'task.context': 'CONTEXT-BLOCK',
  'dev.message': 'DEVELOPER-FOCUS',
  'mr.diff': 'DIFF-BLOCK',
};

/** Every registered var, valued — one vars object that satisfies all templates. */
const ALL_VARS: PromptVars = Object.fromEntries(
  Object.keys(PROMPT_VARS).map(name => [name, `VALUE-${name}`])
) as PromptVars;

/** The template's block record for a block id (notices/ids come from the template itself). */
const blockOf = (nodeKey: string, id: string) => {
  const block = DEFAULT_PROMPT_TEMPLATES[nodeKey]?.internalBlocks.find(b => b.id === id);
  if (!block) throw new Error(`template ${nodeKey} must ship block ${id}`);
  return block;
};

/** The rendered message must reach the final prompt exactly once. */
const occurrences = (haystack: string, needle: string): number =>
  (haystack.match(new RegExp(needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g')) ?? []).length;

describe('the mechanism is additive — empty/absent config changes no bytes', () => {
  it('every template assembles identically with no config, {} and an empty exclusion list', () => {
    for (const key of Object.keys(DEFAULT_PROMPT_TEMPLATES)) {
      const bare = prompts.assemblePrompt(key, ALL_VARS);
      expect(prompts.assemblePrompt(key, ALL_VARS, { config: {} })).toEqual(bare);
      expect(
        prompts.assemblePrompt(key, ALL_VARS, { config: { excluded_data_blocks: [] } })
      ).toEqual(bare);
    }
  });
});

describe('exclusion via excluded_data_blocks (RD2)', () => {
  it('review with excluded diff drops the Diff block, emits its notice, keeps the task context', () => {
    const asm = prompts.assemblePrompt('review', REVIEW_VARS, {
      config: { excluded_data_blocks: ['diff'] },
    });
    // the Diff: block is gone from blocks and final
    expect(asm.blocks.some(b => b.text.startsWith('Diff:'))).toBe(false);
    expect(asm.final).not.toContain('DIFF-BLOCK');
    // the diff notice IS in warnings — and never in the prompt itself
    const notice = blockOf('review', 'diff').notice ?? '';
    expect(asm.warnings).toEqual([notice]);
    expect(asm.final).not.toContain(notice);
    // the task context block still rides
    expect(asm.blocks.some(b => b.text === 'CONTEXT-BLOCK')).toBe(true);
    expect(asm.final).toContain('CONTEXT-BLOCK');
  });

  it('an unknown id is filtered out — all blocks ride, no warnings (RD13)', () => {
    const bare = prompts.assemblePrompt('review', REVIEW_VARS);
    const asm = prompts.assemblePrompt('review', REVIEW_VARS, {
      config: { excluded_data_blocks: ['bogus'] },
    });
    expect(asm).toEqual(bare);
  });
});

describe('exclusion on a custom body (RD3 — Path 2)', () => {
  it('the block is suppressed on the prompt_body path and D2 re-attach composes unchanged', () => {
    const asm = prompts.assemblePrompt('review', REVIEW_VARS, {
      body: 'Custom body',
      config: { excluded_data_blocks: ['diff'] },
    });
    expect(asm.body).toBe('Custom body');
    expect(asm.blocks.some(b => b.text.startsWith('Diff:'))).toBe(false);
    expect(asm.warnings).toEqual([blockOf('review', 'diff').notice ?? '']);
    // D2 re-attach still composes: the developer message rides as a block
    expect(asm.blocks.some(b => b.text === 'DEVELOPER-FOCUS')).toBe(true);
    expect(occurrences(asm.final, 'DEVELOPER-FOCUS')).toBe(1);
  });

  it('a body referencing the excluded var renders the real value exactly once (RD12 relocation)', () => {
    const asm = prompts.assemblePrompt('review', REVIEW_VARS, {
      body: 'Review the diff inline: {{mr.diff}}',
      config: { excluded_data_blocks: ['diff'] },
    });
    // the block is suppressed AND the body renders the real var value —
    // no double-inclusion of the diff
    expect(asm.blocks.some(b => b.text.startsWith('Diff:'))).toBe(false);
    expect(occurrences(asm.final, 'DIFF-BLOCK')).toBe(1);
    expect(asm.final).toContain('Review the diff inline: DIFF-BLOCK');
  });
});

describe('exclusion per kind — each id drops exactly its block and emits exactly its notice', () => {
  it('plan: excluding planContext drops only the plan-context block', () => {
    const asm = prompts.assemblePrompt('plan', ALL_VARS, {
      config: { excluded_data_blocks: ['planContext'] },
    });
    expect(asm.final).not.toContain('VALUE-plan.context');
    expect(asm.warnings).toEqual([blockOf('plan', 'planContext').notice ?? '']);
    // the locked contract + rules still ride
    expect(asm.blocks.some(b => b.kind === 'contract')).toBe(true);
    expect(asm.blocks.some(b => b.kind === 'rules')).toBe(true);
  });

  it('pipeline_fix: excluding ciLogs drops only the failed-job-logs block', () => {
    const asm = prompts.assemblePrompt('pipeline_fix', ALL_VARS, {
      config: { excluded_data_blocks: ['ciLogs'] },
    });
    expect(asm.final).not.toContain('VALUE-ci.logs');
    expect(asm.warnings).toEqual([blockOf('pipeline_fix', 'ciLogs').notice ?? '']);
    expect(asm.final).toContain('VALUE-run.branch');
  });

  it('resolve: excluding mrComments and setupNote drops exactly those two blocks', () => {
    const asm = prompts.assemblePrompt('resolve', ALL_VARS, {
      config: { excluded_data_blocks: ['mrComments', 'setupNote'] },
    });
    expect(asm.final).not.toContain('VALUE-mr.comments');
    expect(asm.final).not.toContain('VALUE-run.setupNote');
    expect(asm.warnings).toEqual([
      blockOf('resolve', 'mrComments').notice ?? '',
      blockOf('resolve', 'setupNote').notice ?? '',
    ]);
    // the locked contract still rides
    expect(asm.final).toContain('VALUE-engine.contract');
  });
});

describe('notice-before-render guarantee — dropped blocks never touch their vars', () => {
  const key = 'exclusion_probe';
  const probe: PromptTemplate = {
    label: 'probe',
    description: 'probe',
    userTemplate: 'Body.',
    internalBlocks: [
      { kind: 'data', id: 'probeBlock', text: 'required {{engine.contract}}', notice: 'probe notice' },
    ],
    variables: [],
    mode: 'agent',
  };

  it('assembling with the block riding throws on its required var; excluded, it never throws', () => {
    DEFAULT_PROMPT_TEMPLATES[key] = probe;
    try {
      // riding: the strict render fails loudly on the missing required var
      expect(() => prompts.assemblePrompt(key, {})).toThrow(PromptVarError);
      // excluded: the block drops BEFORE rendering — vars never touched
      const asm = prompts.assemblePrompt(key, {}, {
        config: { excluded_data_blocks: ['probeBlock'] },
      });
      expect(asm.blocks).toEqual([]);
      expect(asm.warnings).toEqual(['probe notice']);
    } finally {
      delete DEFAULT_PROMPT_TEMPLATES[key];
    }
  });
});

describe('blockGates — declarative gate evaluation (§3.2/D2, synthetic)', () => {
  const config = { excluded_data_blocks: ['diff'], mode: 'remote' };

  it("data.diff=false passes when the block is excluded, fails when it is riding", () => {
    expect(gatePasses('data.diff=false', config, { diff: false })).toBe(true);
    expect(gatePasses('data.diff=false', config, { diff: true })).toBe(false);
  });

  it("data.diff=true is the inverse", () => {
    expect(gatePasses('data.diff=true', config, { diff: true })).toBe(true);
    expect(gatePasses('data.diff=true', config, { diff: false })).toBe(false);
  });

  it('a config-key gate compares String(config[key])', () => {
    expect(gatePasses('mode=remote', config, {})).toBe(true);
    expect(gatePasses('mode=local', config, {})).toBe(false);
    // numbers stringify for the comparison
    expect(gatePasses('ci.pipelineId=42', { 'ci.pipelineId': 42 }, {})).toBe(true);
  });

  it('a config key absent from the config never passes', () => {
    expect(gatePasses('mode=remote', {}, {})).toBe(false);
    expect(gatePasses('mode=remote', {}, { diff: true })).toBe(false);
  });

  it('an invalid gate (no =, or an empty key/value) returns the invalid marker', () => {
    expect(gatePasses('noEqualsSign', config, {})).toBe(GATE_INVALID);
    expect(gatePasses('=true', config, {})).toBe(GATE_INVALID);
    expect(gatePasses('mode=', config, {})).toBe(GATE_INVALID);
  });

  it('the invalid-gate warning text names the gate and the block kind', () => {
    expect(invalidGateWarning('nonsense', 'data')).toBe("invalid gate 'nonsense' on a data block");
  });
});
