import { describe, expect, it } from 'vitest';
import { lintTemplate } from './templateLint';
import { lintNodeTrigger } from './lintNodeTrigger';

describe('template-lint — node triggers', () => {
  it('flags unknown wait_for sources (either spelling)', () => {
    const camel: Parameters<typeof lintNodeTrigger>[2] = [];
    lintNodeTrigger('node "pipeline"', { type: 'auto', waitFor: 'gitlab_pipeline' }, camel, 'pipeline');
    expect(camel.some(p => /unknown wait_for/.test(p.message))).toBe(true);
    const snake: Parameters<typeof lintNodeTrigger>[2] = [];
    lintNodeTrigger('node "pipeline"', { type: 'auto', wait_for: 'gitlab_pipeline' }, snake, 'pipeline');
    expect(snake.some(p => /unknown wait_for/.test(p.message))).toBe(true);
  });

  it("flags non-numeric minutes and non-boolean wait_for_approval (the parser's messages)", () => {
    const minutes: Parameters<typeof lintNodeTrigger>[2] = [];
    lintNodeTrigger('node "resolve"', { type: 'debounced', minutes: 'ten' }, minutes, 'resolve');
    expect(minutes.some(p => /invalid node trigger minutes/.test(p.message))).toBe(true);
    const flag: Parameters<typeof lintNodeTrigger>[2] = [];
    lintNodeTrigger('node "plan"', { type: 'manual', wait_for_approval: 'yes' }, flag, 'plan');
    expect(flag.some(p => /invalid wait_for_approval/.test(p.message))).toBe(true);
  });

  it('flags the rejected debounced + approval combination', () => {
    const problems: Parameters<typeof lintNodeTrigger>[2] = [];
    lintNodeTrigger('node "resolve"', { type: 'debounced', wait_for_approval: true }, problems, 'resolve');
    expect(problems.some(p => /debounced node cannot hold for approval/.test(p.message))).toBe(true);
  });

  it('accepts every canonical shape lint-clean', () => {
    for (const trigger of [
      undefined,
      {},
      { type: 'auto' },
      { type: 'manual', wait_for_approval: true },
      { type: 'auto', wait_for_approval: false, wait_for: 'comments' },
      { type: 'debounced', minutes: 10 },
    ]) {
      const problems: Parameters<typeof lintNodeTrigger>[2] = [];
      lintNodeTrigger('node "plan"', trigger, problems, 'plan');
      expect(problems).toEqual([]);
    }
  });

  it('rejects the removed approval start type (the approval gate rides wait_for_approval)', async () => {
    const lint = await lintTemplate(
      [
        {
          key: 'pipeline',
          nodeTemplateId: 'nt_pipeline',
          inputMap: {},
          config: {},
          trigger: { type: 'approval' },
        },
      ],
      [],
      { nt_pipeline: { kind: 'builtin', config: {}, key: 'pipeline', isBuiltin: true } }
    );
    expect(lint.error).toMatch(/unknown node trigger type "approval"/);
  });

  it('rejects debounced + approval through the save-time lintTemplate path', async () => {
    const lint = await lintTemplate(
      [
        {
          key: 'resolve',
          nodeTemplateId: 'nt_resolve',
          inputMap: {},
          config: {},
          trigger: { type: 'debounced', wait_for_approval: true },
        },
      ],
      [],
      { nt_resolve: { kind: 'builtin', config: {}, key: 'resolve', isBuiltin: true } }
    );
    expect(lint.error).toMatch(/debounced node cannot hold for approval/);
  });

  it('flags unknown trigger types', async () => {
    const lint = await lintTemplate(
      [
        {
          key: 'plan',
          nodeTemplateId: 'nt_plan',
          inputMap: {},
          config: {},
          trigger: { type: 'webhook' },
        },
      ],
      [],
      { nt_plan: { kind: 'builtin', config: {}, key: 'plan', isBuiltin: true } }
    );
    expect(lint.error).toMatch(/unknown node trigger type/);
  });
});
