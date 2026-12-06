/**
 * Strict rendering + D2 re-attach (prompt-mechanism.md §3.4/§3.5/§10-D2):
 *
 * - Engine-authored text (internal blocks, the default `userTemplate`
 *   render): an unregistered `{{token}}` or a missing *required* var throws
 *   the typed `PromptVarError` — no silent empty render.
 * - User-supplied bodies (`opts.body`): registered refs resolve in place;
 *   an unregistered token is user text — left verbatim, reported as a
 *   warning on the assembly.
 * - D2: a custom body that drops the `{{dev.message}}` slot gets the
 *   developer's message re-attached as one ordinary `data` block (Path 2
 *   only — the verbatim `resolve(…, override)` path is untouched).
 */
import { describe, expect, it } from 'vitest';
import { prompts } from './promptLibrary';
import { PromptVarError } from './vars/promptVarError';
import { DEFAULT_PROMPT_TEMPLATES, type PromptTemplate } from './promptDefaults';
import type { PromptVars } from './vars/promptVars';

const REVIEW_VARS: PromptVars = {
  'task.key': 'T-1',
  'task.type': 'bug',
  'task.summary': 'SUMMARY-BLOCK',
  'task.context': 'CONTEXT-BLOCK',
  'dev.message': 'DEVELOPER-FOCUS',
  'mr.diff': 'DIFF-BLOCK',
};

/** The rendered message must reach the final prompt exactly once. */
const occurrences = (haystack: string, needle: string): number =>
  (haystack.match(new RegExp(needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g')) ?? []).length;

describe('strict engine render (§3.5)', () => {
  it("a required var missing at render throws PromptVarError (resolve's locked contract carries the only required var)", () => {
    // the resolve contract block references {{engine.contract}} (required);
    // assembling without it fails loudly instead of rendering ""
    expect(() => prompts.assemblePrompt('resolve', {})).toThrow(PromptVarError);
    expect(() => prompts.assemblePrompt('resolve', {})).toThrow(
      /required prompt variable \{\{engine\.contract\}\} was not provided for the resolve prompt/
    );
  });

  it('an unregistered token in engine-authored text throws PromptVarError (defense in depth at render)', () => {
    // the arch test pins every shipped template clean; this injects a bad
    // template to exercise the render-time throw itself
    const key = 'strict_render_probe';
    const probe: PromptTemplate = {
      label: 'probe',
      description: 'probe',
      userTemplate: 'Body with {{not_registered_var}} token.',
      internalBlocks: [],
      variables: [],
      mode: 'agent',
    };
    DEFAULT_PROMPT_TEMPLATES[key] = probe;
    try {
      expect(() => prompts.assemblePrompt(key, {})).toThrow(
        /unknown prompt variable \{\{not_registered_var\}\} in engine-authored prompt text \(strict_render_probe\)/
      );
    } finally {
      delete DEFAULT_PROMPT_TEMPLATES[key];
    }
  });

  it('a required var referenced in a user body throws too — required is required wherever it renders', () => {
    expect(() =>
      prompts.assemblePrompt('plan', { 'task.context': 'C', 'task.type': 'bug' }, { body: 'ref {{engine.contract}}' })
    ).toThrow(PromptVarError);
  });
});

describe('user-body rendering + warnings (§3.5)', () => {
  it('an unregistered token in a user body is left verbatim and reported as a warning', () => {
    const asm = prompts.assemblePrompt('review', REVIEW_VARS, {
      body: 'Check {{mystery_var}} and the auth module.',
    });
    expect(asm.warnings).toEqual(['unknown prompt variable {{mystery_var}} in the prompt body']);
    expect(asm.body).toBe('Check {{mystery_var}} and the auth module.');
    expect(asm.final).toContain('{{mystery_var}}');
  });

  it('warnings dedupe a repeated unknown token', () => {
    const asm = prompts.assemblePrompt('review', REVIEW_VARS, {
      body: '{{nope_a}} then {{nope_a}} again',
    });
    expect(asm.warnings).toEqual(['unknown prompt variable {{nope_a}} in the prompt body']);
  });

  it('registered refs in a user body resolve in place (the @-popover promise)', () => {
    const asm = prompts.assemblePrompt(
      'resolve',
      {
        'run.branch': 'fix/branch',
        'dev.message': '',
        'mr.comments': '',
        'engine.contract': 'CONTRACT-DIRECTIVE',
        'run.setupNote': '',
      },
      { body: 'Work on {{run.branch}} please.' }
    );
    expect(asm.body).toBe('Work on fix/branch please.');
    expect(asm.warnings).toEqual([]);
  });

  it('the default render path never warns (engine text is arch-test clean)', () => {
    const asm = prompts.assemblePrompt('review', REVIEW_VARS);
    expect(asm.warnings).toEqual([]);
  });
});

describe('D2 re-attach — custom body without the dev.message slot (§10-D2)', () => {
  it('a custom body lacking the ref re-attaches the developer message as one data block', () => {
    const asm = prompts.assemblePrompt('review', REVIEW_VARS, {
      body: 'Custom review body without the slot.',
    });
    const devBlocks = asm.blocks.filter(b => b.kind === 'data' && b.text === 'DEVELOPER-FOCUS');
    expect(devBlocks).toHaveLength(1);
    expect(asm.final).toContain('Custom review body without the slot.');
    // the message reaches the model exactly once — re-attached, not duplicated
    expect(occurrences(asm.final, 'DEVELOPER-FOCUS')).toBe(1);
  });

  it('a custom body containing the literal {{dev.message}} token renders it in place — no extra block', () => {
    const asm = prompts.assemblePrompt('review', REVIEW_VARS, {
      body: 'Review with the slot: {{dev.message}}',
    });
    expect(asm.body).toBe('Review with the slot: DEVELOPER-FOCUS');
    expect(asm.blocks.filter(b => b.text === 'DEVELOPER-FOCUS')).toHaveLength(0);
    expect(occurrences(asm.final, 'DEVELOPER-FOCUS')).toBe(1);
  });

  it('an empty dev.message re-attaches nothing', () => {
    const asm = prompts.assemblePrompt(
      'review',
      { ...REVIEW_VARS, 'dev.message': '' },
      {
        body: 'Custom body, no developer input.',
      }
    );
    expect(asm.blocks.filter(b => b.text === 'DEVELOPER-FOCUS')).toHaveLength(0);
  });

  it("the default render path is unaffected — the body's own placeholder renders, no extra block", () => {
    const asm = prompts.assemblePrompt('review', REVIEW_VARS);
    expect(occurrences(asm.final, 'DEVELOPER-FOCUS')).toBe(1);
    expect(asm.blocks.filter(b => b.text === 'DEVELOPER-FOCUS')).toHaveLength(0);
  });

  it('templates whose default body carries no dev slot (build) never re-attach', () => {
    const asm = prompts.assemblePrompt(
      'build',
      {
        'run.implementNote': 'IMPLEMENT-NOTE',
        'task.context': 'TASK-CONTEXT',
        'plan.approved': 'APPROVED-PLAN',
        'plan.checklist': 'CHECKLIST',
      },
      { body: 'Custom build body.' }
    );
    expect(asm.blocks).toEqual([]);
    expect(asm.warnings).toEqual([]);
  });

  it('Path 1 — the verbatim resolve(…, override) path is untouched (no blocks, no re-attach)', () => {
    const final = prompts.resolve('review', REVIEW_VARS, 'MY-VERBATIM-OVERRIDE');
    expect(final).toBe('MY-VERBATIM-OVERRIDE');
  });
});
