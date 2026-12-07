import { describe, expect, it } from 'vitest';

import { prompts } from './promptLibrary';
import { PROMPT_VARS } from './vars/promptVars';

/**
 * The editor contract (§3.7): `templateParts` ships the registry metadata
 * the popover and Variables section render (`variableDefs`) and the
 * unrendered run-data blocks (`dataBlocks`, with their stable `id` and
 * exclusion `notice` riding — run-data-selection.md §3.2), so the UI never
 * re-derives variable copy.
 */
describe('templateParts — the editor payload', () => {
  it("carries the registry metadata for the template's variables", () => {
    const parts = prompts.templateParts('resolve');
    if (!parts) {
      throw new Error('the resolve template must ship editor parts');
    }
    for (const def of parts.variableDefs) {
      const registryDef = PROMPT_VARS[def.name as keyof typeof PROMPT_VARS];
      expect(def).toEqual({
        name: def.name,
        label: registryDef.label,
        description: registryDef.description,
        group: registryDef.group,
        internal: registryDef.internal,
      });
    }
    expect(parts.variableDefs.map(d => d.name)).toEqual(parts.variables);
  });

  it('ships the unrendered data blocks so the editor can show the full prompt shape', () => {
    // resolve's data blocks: the comments block + the setup note
    const parts = prompts.templateParts('resolve');
    if (!parts) {
      throw new Error('the resolve template must ship editor parts');
    }
    expect(parts.dataBlocks.length).toBeGreaterThan(0);
    for (const block of parts.dataBlocks) {
      expect(block.text).toMatch(/\{\{/); // unrendered — placeholders intact
    }
    // id + notice ride through on the excludable blocks (§3.2) — resolve's
    // mrComments entry is the canonical example
    const mrComments = parts.dataBlocks.find(b => b.id === 'mrComments');
    expect(mrComments).toBeDefined();
    expect(mrComments?.text).toBe('Open merge-request comments:\n{{mr.comments}}');
    expect(mrComments?.notice).toContain('omitted');
    // a body-only template ships none
    const buildParts = prompts.templateParts('build');
    if (!buildParts) {
      throw new Error('the build template must ship editor parts');
    }
    expect(buildParts.dataBlocks).toEqual([]);
  });

  it("offers mr.baseRef in the review template's popover — declared, non-internal, referenced by no template text (§3.3.1/D8)", () => {
    // the run.mode precedent (run-data-selection.md §3.3.1): the excluded-
    // state developer needs the base to aim inline positions — the var rides
    // the declared `variables` list (so the popover offers it) and its def is
    // non-internal (so the editor renders it); the registry-side def set is
    // pinned by `vars/promptVars.test.ts`.
    const parts = prompts.templateParts('review');
    if (!parts) {
      throw new Error('the review template must ship editor parts');
    }
    expect(parts.variables).toContain('mr.baseRef');
    const baseRef = parts.variableDefs.find(def => def.name === 'mr.baseRef');
    expect(baseRef).toBeDefined();
    expect(baseRef?.internal).toBe(false);
    // referenced by no template text — the body and the locked blocks carry none
    expect(parts.body).not.toContain('{{mr.baseRef}}');
    expect(parts.engineRules).not.toContain('{{mr.baseRef}}');
    expect(parts.outputContract).not.toContain('{{mr.baseRef}}');
    expect(parts.dataBlocks.map(b => b.text).join('\n')).not.toContain('{{mr.baseRef}}');
  });
});
