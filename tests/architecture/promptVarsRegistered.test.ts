/**
 * Architecture (import-based, `noRawSqlOutsideContainment.test.ts` pattern):
 * the prompt-variable registry (`lib/engine/prompts/vars/promptVars.ts`) is
 * the single source of truth for every `{{token}}` a prompt carries
 * (prompt-mechanism.md §3.5). Templates reference registry names, the
 * registry holds no dead entries, and the pre-P1 flat names stay gone —
 * all three checked here against the real template objects, not a file
 * grep, so the gate cannot drift from what actually ships.
 *
 * The fourth §3.5 relationship — every call-site-provided var key is a
 * registry key — is NOT statically testable here: it is type-enforced via
 * `PromptVars` (a mapped key union of the registry), so a call site passing
 * an unregistered name fails `tsc`, not this suite.
 */
import { describe, expect, it } from 'vitest';
import { DEFAULT_PROMPT_TEMPLATES } from '@/lib/engine/prompts/promptDefaults';
import { PROMPT_VARS } from '@/lib/engine/prompts/vars/promptVars';
import { PROMPT_VAR_RENAMES } from '@/lib/engine/prompts/utils/migratePromptVars';

/** `{{token}}` — dotted registry names included (the render regex's shape). */
const TOKEN = /\{\{([\w.]+)\}\}/g;

/** Every static text a template authors: the body plus each internal block. */
const templateTexts = (): { nodeKey: string; text: string }[] =>
  Object.entries(DEFAULT_PROMPT_TEMPLATES).flatMap(([nodeKey, tpl]) => [
    { nodeKey, text: tpl.userTemplate },
    ...tpl.internalBlocks.map(b => ({ nodeKey, text: b.text })),
  ]);

/** The distinct `{{token}}` names appearing in one text. */
const tokensIn = (text: string): string[] => [...text.matchAll(TOKEN)].map(m => m[1]);

describe('promptVarsRegistered', () => {
  it('every {{token}} in template text (bodies + internal blocks) is a registry key', () => {
    const unknown: string[] = [];
    for (const { nodeKey, text } of templateTexts()) {
      for (const name of tokensIn(text)) {
        if (!(name in PROMPT_VARS)) unknown.push(`${nodeKey}: {{${name}}}`);
      }
    }
    expect(unknown).toEqual([]);
  });

  it('every registered var is referenced by some template text or variables list, or marked internal', () => {
    // run.mode is declared-but-unreferenced by design (F3.5: build stopped
    // passing it; no default template carries it in text OR in `variables`).
    // It stays registered for user bodies — the popover offers it and a
    // custom body ref resolves at run time — which this static check cannot
    // see. Every other var is alive through template text or a template's
    // declared `variables` list (the popover offers exactly that list).
    const USER_BODY_ONLY_VARS = new Set(['run.mode']);
    const referenced = new Set([
      ...templateTexts().flatMap(({ text }) => tokensIn(text)),
      ...Object.values(DEFAULT_PROMPT_TEMPLATES).flatMap(tpl => tpl.variables),
    ]);
    const dead = Object.values(PROMPT_VARS)
      .filter(def => !def.internal && !USER_BODY_ONLY_VARS.has(def.name) && !referenced.has(def.name))
      .map(def => def.name);
    expect(dead).toEqual([]);
  });

  it('no old flat variable name appears in any template text (the rename is complete)', () => {
    const stale: string[] = [];
    for (const { nodeKey, text } of templateTexts()) {
      for (const old of Object.keys(PROMPT_VAR_RENAMES)) {
        // optional inner whitespace, matching the migration's token shape
        if (new RegExp(`\\{\\{\\s*${old}\\s*\\}\\}`).test(text)) {
          stale.push(`${nodeKey}: {{${old}}}`);
        }
      }
    }
    expect(stale).toEqual([]);
  });
});
