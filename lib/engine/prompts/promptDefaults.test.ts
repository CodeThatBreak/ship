import { describe, expect, it } from 'vitest';

import { DEFAULT_PROMPT_TEMPLATES, composeTemplate } from './promptDefaults';
import { TASK_PROMPT_VAR_NAMES } from './vars/promptVars';

/**
 * §3.7 invariant: the `@` popover offers `template.variables`, so every
 * built-in template must declare the full `task.*` vocabulary its call sites
 * provide (declaration and provision are coupled per template). The shared
 * builder supplies them at every site; this pins the declaration side.
 */
describe('default prompt templates declare the full task vocabulary', () => {
  it('every built-in template offers every task var in the @ popover', () => {
    for (const [key, tpl] of Object.entries(DEFAULT_PROMPT_TEMPLATES)) {
      for (const name of TASK_PROMPT_VAR_NAMES) {
        expect(tpl.variables, `${key} is missing ${name}`).toContain(name);
      }
    }
  });

  it('declaring variables never changes the rendered default output', () => {
    // `variables` feeds the popover only, never composition: the same template
    // with an empty declaration composes byte-identically.
    for (const [key, tpl] of Object.entries(DEFAULT_PROMPT_TEMPLATES)) {
      expect(composeTemplate({ ...tpl, variables: [] }), key).toBe(composeTemplate(tpl));
    }
  });
});
