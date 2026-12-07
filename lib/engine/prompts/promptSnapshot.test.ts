/**
 * RD1 byte-parity snapshots (run-data-selection.md §7): every default
 * template's assembled prompt is pinned in its three config states —
 * `excluded_data_blocks` absent, empty, and the full exclusion list — with
 * `assembly.blocks` (kinds + texts) riding inside each pin, so a future
 * reorder or reword of engine-authored text fails the snapshot, not just an
 * equality check.
 *
 * The review pin embeds the ACCEPTED one-sentence contract reword (see the
 * comment inside the loop); every OTHER template's snapshots must remain
 * byte-identical to the pre-change behavior. The mechanism's additivity is
 * separately guaranteed by the equality assertions in
 * `promptExclusion.test.ts` — here the bytes themselves are the record.
 */
import { describe, expect, it } from 'vitest';
import { prompts } from './promptLibrary';
import { DEFAULT_PROMPT_TEMPLATES } from './promptDefaults';
import type { PromptVars } from './vars/promptVars';

/**
 * One representative vars fixture for all seven templates (the
 * `promptStrictRender.test.ts` marker style): every registry var the
 * templates reference carries a distinctive value, so each pin shows where
 * the data lands — `engine.contract` (the one required var) rides as its
 * directive stand-in.
 */
const SNAPSHOT_VARS: PromptVars = {
  'task.key': 'DEMO-142',
  'task.type': 'bug',
  'task.summary': 'TASK-SUMMARY',
  'task.context': 'TASK-CONTEXT-BLOCK',
  'dev.message': 'DEVELOPER-FOCUS',
  'plan.context': 'PLAN-CONTEXT-BLOCK',
  'plan.approved': 'APPROVED-PLAN-BLOCK',
  'plan.checklist': 'PLAN-CHECKLIST-BLOCK',
  'mr.diff': 'MR-DIFF-BLOCK',
  'mr.baseRef': 'main',
  'mr.comments': 'MR-COMMENTS-BLOCK',
  'run.branch': 'fix/demo-142',
  'run.checkoutNote': 'CHECKOUT-NOTE',
  'run.implementNote': 'IMPLEMENT-NOTE',
  'run.setupNote': 'SETUP-NOTE',
  'ci.logs': 'CI-LOGS-BLOCK',
  'ci.pipelineId': '42',
  'engine.contract': 'ENGINE-CONTRACT-DIRECTIVE',
};

/** The template's id'd data blocks, in template order — the exclusion list input. */
const iddBlockIds = (key: string): string[] => {
  const tpl = DEFAULT_PROMPT_TEMPLATES[key];
  if (!tpl) throw new Error(`template ${key} must exist`);
  return tpl.internalBlocks.flatMap(b => (b.id != null ? [b.id] : []));
};

const assemble = (key: string, config?: Record<string, unknown>) =>
  config === undefined
    ? prompts.assemblePrompt(key, SNAPSHOT_VARS)
    : prompts.assemblePrompt(key, SNAPSHOT_VARS, { config });

describe('RD1 byte-parity snapshots — every default template in every exclusion state (§7)', () => {
  for (const key of Object.keys(DEFAULT_PROMPT_TEMPLATES)) {
    const ids = iddBlockIds(key);
    describe(key, () => {
      it('absent config — the default-run bytes, pinned (RD1)', () => {
        // For `review` this pin embeds the ACCEPTED one-sentence contract
        // reword — `Review the merge request's changes.`
        // (run-data-selection.md §3.3.1/RD1), the design's single deliberate
        // byte change to any template text. Every OTHER template's snapshot
        // must stay byte-identical to the pre-change behavior; the
        // mechanism's additivity is separately guaranteed by the equality
        // assertions in `promptExclusion.test.ts`.
        expect(assemble(key)).toMatchSnapshot();
      });

      it('empty excluded_data_blocks — byte-identical to absent config', () => {
        expect(assemble(key, { excluded_data_blocks: [] })).toMatchSnapshot();
      });

      if (ids.length > 0) {
        it('every data block excluded — blocks dropped, notices riding warnings', () => {
          // the full exclusion state: each of the template's ids listed —
          // the blocks vanish from `blocks`/`final`, their notices land in
          // `warnings` (never in the prompt itself)
          expect(assemble(key, { excluded_data_blocks: ids })).toMatchSnapshot();
        });
      } else {
        it('carries no data blocks — no third exclusion state exists', () => {
          // plan_refine / build / build_refine declare no ids and no
          // `excluded_data_blocks` key (run-data-selection.md §3.3): the
          // absent and empty states above already cover their full surface.
          expect(ids).toEqual([]);
        });
      }
    });
  }
});
