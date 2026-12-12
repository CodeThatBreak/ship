import 'server-only';

import { pipelineFixTemplate } from '../nodes/kinds/pipeline/promptTemplate';
import {
  verifyAgentTemplate,
  verifyFixAgentTemplate,
  verifyFixTemplate,
} from '../nodes/kinds/verify/promptTemplate';
import { resolveTemplate } from '../nodes/kinds/resolve/promptTemplate';
import { AgentOutputError } from '../nodes/shared/agent/outputError/outputErrorExports';
import { PLAN_TURN_OUTPUT_JSON_SCHEMA } from '../nodes/kinds/plan/schema';
import { REVIEW_COMMENTS_JSON_SCHEMA } from '../nodes/kinds/review/schema';
import type { PlanDataBlockId } from '../nodes/kinds/plan/constants/dataBlocks';
import type { ReviewDataBlockId } from '../nodes/kinds/review/constants/dataBlocks';
import { TASK_PROMPT_VAR_NAMES, type PromptVarName } from './vars/promptVars';

/**
 * The default prompt templates as an explicit three-part split:
 *
 *   1. `userTemplate` — the user-editable body (the prompt modal's textarea)
 *   2. rules blocks   — engine-authored behavioral rules (locked, shown in the
 *      modal's Rules section)
 *   3. output contract — the machine-parsed output-format block (locked, shown
 *      read-only in the modal's Output contract section)
 *
 * `data` blocks carry live run data (diffs, logs, comments, context packs).
 *
 * Node-owned templates (`resolve`, `pipeline_fix`, `verify_fix`,
 * `verify_agent`, `verify_fix_agent`) live in the node's own
 * folder — `lib/engine/nodes/kinds/<node>/promptTemplate.ts` (AGENTS §2.3) —
 * and are registered here instead of defined inline, so each node's prompt
 * stays next to its code: `promptDefaults` is the registry, not the author.
 *
 * The blocks compose back to the exact strings that were hardcoded in the
 * pre-Phase-2 `nodes.ts` and carried verbatim through earlier phases:
 * `composeTemplate` joins body + blocks with blank lines. The pipeline_fix
 * composition is that string plus the fix-push vocabulary (F7/F8,
 * pipeline-external-watch.md) — its template now lives with the pipeline
 * node; review and resolve assemble the body first (previously buried
 * mid-template and DUPLICATED — the old prefix-strip approach failed for
 * them because the body placeholder is not the template's first line). The
 * plan-family and review output contracts are NOT hand-authored: their
 * contract blocks are the schema-generated `AgentOutputError.directive()`
 * (step 05) — the same text the run path appends, so the advertised schema
 * can never drift from the validator.
 *
 * Variables are the canonical dotted names of the registry
 * (`vars/promptVars.ts`) — the rename and its rationale are specified in
 * `docs/engine-overhaul/prompt-mechanism.md` (§3.2/§6).
 */

export interface PromptBlock {
  /** "rules"/"contract" are engine-authored and locked; "data" is live run data. */
  kind: 'rules' | 'contract' | 'data';
  /** static text — may carry {{vars}} rendered at run time */
  text: string;
  /** Stable block id — marks a data block as user-excludable (opts it into `excluded_data_blocks`). */
  id?: string;
  /** Developer-facing alert, emitted to assembly.warnings when this block is excluded — never prompt text. */
  notice?: string;
  /** Render only when config/derived state matches — e.g. 'data.diff=false' (for families that later author replacement copy). */
  gate?: string;
}

export interface PromptTemplate {
  label: string;
  description: string;
  /**
   * The user-editable body shown in the prompt modal. Internal instructions
   * (rules, output contracts, run data) live in `internalBlocks` and are
   * appended automatically at run time.
   */
  userTemplate: string;
  /** Ordered internal blocks appended after the body at run time. */
  internalBlocks: PromptBlock[];
  /** The template's variables — canonical registry names (`vars/promptVars.ts`). */
  variables: PromptVarName[];
  mode: 'agent' | 'plan';
}

/** The full prompt string — body and internal blocks joined by blank lines. */
export function composeTemplate(tpl: PromptTemplate): string {
  return [tpl.userTemplate, ...tpl.internalBlocks.map(b => b.text)].filter(s => s.length > 0).join('\n\n');
}

export const DEFAULT_PROMPT_TEMPLATES: Record<string, PromptTemplate> = {
  // plan's single run-data block ({{plan.context}}) is id'd and excludable via
  // the kind's `excluded_data_blocks` config key (run-data-selection.md §3.1/§3.3).
  plan: {
    label: 'Simple plan',
    description: 'Sent to the planning agent for a straightforward ticket. Returns JSON with markdown + steps.',
    userTemplate: [
      `You are planning the implementation of a {{task.type}} ticket. Read the repository to ground the plan in the actual code.`,
      ``,
      `{{task.context}}`,
    ].join('\n'),
    internalBlocks: [
      {
        kind: 'data',
        id: 'planContext' satisfies PlanDataBlockId,
        text: `{{plan.context}}`,
        notice: `The plan context is omitted. The planner loses visibility of the current checklist (including developer hand edits). Provide what the plan needs in the body via {{plan.context}}, or leave this block included.`,
      },
      // the schema-generated directive (step 05) — byte-identical to the one
      // the plan retry prompt appends (PlanOutputContract.turnRetryPrompt)
      { kind: 'contract', text: AgentOutputError.directive(PLAN_TURN_OUTPUT_JSON_SCHEMA) },
      {
        kind: 'rules',
        text: [
          `Rules:`,
          `- "markdown" is the full plan document rendered to the user — be thorough and well-structured`,
          `- list the exact files to create/change and why, call out risks and edge cases, keep it scoped to the ticket`,
          `- "steps" is REQUIRED — a non-empty ordered array; each "id" must be a unique short string (s1, s2, …)`,
          `- each step "title" is a non-empty imperative sentence; "detail" is 1-2 sentences`,
          `- each step "files" lists the exact paths it touches; use [] when no files`,
          `- do NOT add any fields not listed above`,
          `- you may reply without "plan" while clarifying — publish with "plan" when the checklist is ready`,
        ].join('\n'),
      },
    ],
    variables: [...TASK_PROMPT_VAR_NAMES, 'plan.context'],
    mode: 'plan',
  },
  plan_refine: {
    label: 'Plan refinement',
    description:
      'Sent when a conversation message lands on the plan node (follow-up on the same agent): the response is always a reply, and carries the updated plan only when the message asks for one.',
    userTemplate: [
      `The conversation continues. The developer's latest message is:`,
      ``,
      `"""`,
      `{{dev.message}}`,
      `"""`,
      ``,
      `{{plan.context}}`,
      ``,
      `Answer the developer. If — and only if — the message asks for a change to the plan itself,`,
      `ALSO return the updated plan in the "plan" field of the output contract below.`,
      ``,
      `Rules:`,
      `- omit "plan" for questions, critiques, status requests — do NOT echo the plan back unchanged`,
      `- when "plan" IS present it must be the COMPLETE plan response — reuse existing step ids so unchanged`,
      `  steps keep their identity`,
      `- the "Current checklist" in your context may include developer hand edits — treat them as`,
      `  intent and preserve them unless the message changes them`,
    ].join('\n'),
    internalBlocks: [
      // the schema-generated directive (step 05) — the same PlanTurnOutput
      // contract the plan retry prompt re-states
      { kind: 'contract', text: AgentOutputError.directive(PLAN_TURN_OUTPUT_JSON_SCHEMA) },
    ],
    variables: [...TASK_PROMPT_VAR_NAMES, 'dev.message', 'plan.context'],
    mode: 'plan',
  },
  build: {
    label: 'Code changes',
    description: 'Sent to the coding agent to implement the approved plan and push to a branch.',
    userTemplate: [
      `{{run.implementNote}}`,
      ``,
      `{{task.context}}`,
      ``,
      `## Approved plan\n{{plan.approved}}`,
      ``,
      `{{plan.checklist}}`,
    ].join('\n'),
    internalBlocks: [],
    // branch/mode are no longer declared: no template text references them
    // and build stops passing them (prompt-mechanism.md F3.5/§6).
    // run.implementNote, NOT dev.message: the slot is the engine-computed
    // implementation directive (mode instructions + setup advisory) — the
    // developer's input on build rides build_refine.
    variables: [...TASK_PROMPT_VAR_NAMES, 'run.implementNote', 'plan.approved', 'plan.checklist'],
    mode: 'agent',
  },
  build_refine: {
    label: 'Build refinement',
    description: 'Sent when the developer requests changes to the build output (follow-up on the same agent).',
    userTemplate: [
      `The developer requested changes to your implementation:`,
      `"""\n{{dev.message}}\n"""`,
      `Update the code accordingly, commit and push to the same branch.`,
    ].join('\n'),
    internalBlocks: [],
    variables: [...TASK_PROMPT_VAR_NAMES, 'dev.message'],
    mode: 'agent',
  },
  pipeline_fix: pipelineFixTemplate,
  verify_fix: verifyFixTemplate,
  verify_agent: verifyAgentTemplate,
  verify_fix_agent: verifyFixAgentTemplate,
  review: {
    label: 'AI review',
    description: 'Sent to the review agent to analyse the MR diff and post inline comments.',
    // Role framing lives in the editable body (matching resolve's pattern,
    // AGENTS §3.2): the user can read, tune or replace it — the locked
    // blocks carry no "who you are" prose that would silently override
    // their edit. The locked contract keeps the review rules + the
    // schema-generated directive. The run-data blocks are id'd and
    // excludable via the kind's `excluded_data_blocks` config key
    // (run-data-selection.md §3.1/§3.3); the contract's first line is
    // state-neutral (§3.3.1).
    userTemplate: [
      `You are a senior engineer reviewing a merge request for {{task.type}} {{task.key}}.`,
      ``,
      `{{dev.message}}`,
    ].join('\n'),
    internalBlocks: [
      {
        kind: 'contract',
        text: [
          // reworded from "Review the diff below." (run-data-selection.md
          // §3.3.1): this contract is engine-authored locked text and must
          // stay true in every exclusion state — with the `diff` block
          // excluded and no replacement copy, "the diff below" would be a
          // false claim the model reads as authoritative (§3.3 claim audit).
          // This is the design's ONLY deliberate byte change to template text.
          `Review the merge request's changes.`,
          `Only flag genuine issues (bugs, correctness, security, meaningful maintainability). If none, return [].`,
          ``,
          // the schema-generated directive (step 05) — the review response is
          // an ARRAY, so the directive carries the "array" shape
          AgentOutputError.directive(REVIEW_COMMENTS_JSON_SCHEMA, 'array'),
        ].join('\n'),
      },
      {
        kind: 'data',
        id: 'taskContext' satisfies ReviewDataBlockId,
        text: `{{task.context}}`,
        notice: `The task context is omitted. The agent sees only the task key/type from the body. Provide the description in the body if the review needs it.`,
      },
      {
        kind: 'data',
        id: 'diff' satisfies ReviewDataBlockId,
        text: `Diff:\n{{mr.diff}}`,
        notice: [
          `The MR diff is omitted from this prompt.`,
          `The agent can derive the changed files from the repository (it runs on the MR branch) —`,
          `if you want that, say so in the body and tell it to diff against {{mr.baseRef}}.`,
          `Inline comments are validated against the host's diff positions: positions computed`,
          `against a different base fail the node.`,
        ].join(' '),
      },
    ],
    // mr.baseRef follows the run.mode precedent: registered, declared in the
    // template's variables, referenced by no template text, offered in the
    // popover for custom bodies (docs/engine-overhaul/run-data-selection.md
    // §3.3.1, D8).
    variables: [...TASK_PROMPT_VAR_NAMES, 'dev.message', 'mr.diff', 'mr.baseRef'],
    mode: 'agent',
  },
  resolve: resolveTemplate,
};
