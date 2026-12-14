import { describe, expect, it } from 'vitest';
import { PROMPT_VARS } from './promptVars';

/**
 * The canonical set pinned by `docs/engine-overhaul/prompt-mechanism.md`
 * §3.2/§6 — asserting the exact key set so accidental additions or omissions
 * fail here instead of drifting into templates and call sites.
 */
const DOC_VAR_NAMES = [
  'task.context',
  'task.key',
  'task.summary',
  'task.type',
  'task.description',
  'task.status',
  'task.priority',
  'task.issue_type',
  // the canonical classification (docs/canonical-task-fields-plan.md §2) —
  // task.status/priority/issue_type keep serving the verbatim provider labels
  'task.canonical_status',
  'task.canonical_priority',
  'task.canonical_issue_type',
  'task.repo_url',
  'dev.message',
  'plan.context',
  'plan.approved',
  'plan.checklist',
  'mr.diff',
  'mr.comments',
  // docs/engine-overhaul/run-data-selection.md §3.3.1 (D8) — the base-ref
  // run-data var, a normal popover var
  'mr.baseRef',
  'run.branch',
  'run.checkoutNote',
  'run.implementNote',
  'run.mode',
  'run.setupNote',
  'ci.logs',
  'ci.pipelineId',
  // the verify sandbox family (verify-sandbox-node plan Task 4.1) — the fix
  // run's live data: the failed report, the base URL, the verify command
  'sb.baseUrl',
  'sb.report',
  'sb.verifyCommand',
  'engine.contract',
];

describe('PROMPT_VARS — the canonical variable registry', () => {
  it("registers exactly the doc's canonical set", () => {
    expect(Object.keys(PROMPT_VARS).sort()).toEqual([...DOC_VAR_NAMES].sort());
  });

  it('every registered var has a non-empty label and description', () => {
    for (const def of Object.values(PROMPT_VARS)) {
      expect(def.label.trim().length).toBeGreaterThan(0);
      expect(def.description.trim().length).toBeGreaterThan(0);
    }
  });

  it("each def's name matches its registry key", () => {
    for (const [key, def] of Object.entries(PROMPT_VARS)) {
      expect(def.name).toBe(key);
    }
  });

  it('engine.contract is internal + required; every other var is neither', () => {
    expect(PROMPT_VARS['engine.contract'].internal).toBe(true);
    expect(PROMPT_VARS['engine.contract'].required).toBe(true);
    for (const [key, def] of Object.entries(PROMPT_VARS)) {
      if (key === 'engine.contract') continue;
      expect(def.internal).toBe(false);
      expect(def.required).toBe(false);
    }
  });

  it('names are dotted family.name — lowerCamelCase or snake_case after the family dot (§3.2)', () => {
    for (const name of Object.keys(PROMPT_VARS)) {
      expect(name).toMatch(/^[a-z]+\.[a-z][a-zA-Z0-9]*(?:_[a-z][a-zA-Z0-9]*)*$/);
    }
  });
});
