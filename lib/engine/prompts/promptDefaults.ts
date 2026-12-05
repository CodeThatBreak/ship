import "server-only";

import { pipelineFixTemplate } from "../nodes/kinds/pipeline/promptTemplate";
import { resolveTemplate } from "../nodes/kinds/resolve/promptTemplate";
import { AgentOutputError } from "../nodes/shared/agent/outputError/outputErrorExports";
import {
  PLAN_TURN_OUTPUT_JSON_SCHEMA,
} from "../nodes/kinds/plan/schema";
import { REVIEW_COMMENTS_JSON_SCHEMA } from "../nodes/kinds/review/schema";
import type { PromptVarName } from "./vars/promptVars";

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
 * Node-owned templates (`resolve`, `pipeline_fix`) live in the node's own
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
  kind: "rules" | "contract" | "data";
  /** static text — may carry {{vars}} rendered at run time */
  text: string;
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
  mode: "agent" | "plan";
}

/** The full prompt string — body and internal blocks joined by blank lines. */
export function composeTemplate(tpl: PromptTemplate): string {
  return [tpl.userTemplate, ...tpl.internalBlocks.map((b) => b.text)]
    .filter((s) => s.length > 0)
    .join("\n\n");
}

export const DEFAULT_PROMPT_TEMPLATES: Record<string, PromptTemplate> = {
  plan: {
    label: "Simple plan",
    description:
      "Sent to the planning agent for a straightforward ticket — returns JSON with markdown + steps.",
    userTemplate: [
      `You are planning the implementation of a {{task.type}} ticket. Read the repository to ground the plan in the actual code.`,
      ``,
      `{{task.context}}`,
    ].join("\n"),
    internalBlocks: [
      { kind: "data", text: `{{plan.context}}` },
      // the schema-generated directive (step 05) — byte-identical to the one
      // the plan retry prompt appends (PlanOutputContract.turnRetryPrompt)
      { kind: "contract", text: AgentOutputError.directive(PLAN_TURN_OUTPUT_JSON_SCHEMA) },
      {
        kind: "rules",
        text: [
          `Rules:`,
          `- "markdown" is the full plan document rendered to the user — be thorough and well-structured`,
          `- list the exact files to create/change and why, call out risks and edge cases, keep it scoped to the ticket`,
          `- "steps" is REQUIRED — a non-empty ordered array; each "id" must be a unique short string (s1, s2, …)`,
          `- each step "title" is a non-empty imperative sentence; "detail" is 1-2 sentences`,
          `- each step "files" lists the exact paths it touches; use [] when no files`,
          `- do NOT add any fields not listed above`,
          `- you may reply without "plan" while clarifying — publish with "plan" when the checklist is ready`,
        ].join("\n"),
      },
    ],
    variables: ["task.context", "task.type", "plan.context"],
    mode: "plan",
  },
  plan_refine: {
    label: "Plan refinement",
    description:
      "Sent when a conversation message lands on the plan node (follow-up on the same agent): the response is always a reply, and carries the updated plan only when the message asks for one.",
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
    ].join("\n"),
    internalBlocks: [
      // the schema-generated directive (step 05) — the same PlanTurnOutput
      // contract the plan retry prompt re-states
      { kind: "contract", text: AgentOutputError.directive(PLAN_TURN_OUTPUT_JSON_SCHEMA) },
    ],
    variables: ["dev.message", "plan.context"],
    mode: "plan",
  },
  build: {
    label: "Code changes",
    description:
      "Sent to the coding agent to implement the approved plan and push to a branch.",
    userTemplate: [
      `{{run.implementNote}}`,
      ``,
      `{{task.context}}`,
      ``,
      `## Approved plan\n{{plan.approved}}`,
      ``,
      `{{plan.checklist}}`,
    ].join("\n"),
    internalBlocks: [],
    // branch/mode are no longer declared: no template text references them
    // and build stops passing them (prompt-mechanism.md F3.5/§6).
    // run.implementNote, NOT dev.message: the slot is the engine-computed
    // implementation directive (mode instructions + setup advisory) — the
    // developer's input on build rides build_refine.
    variables: ["run.implementNote", "task.context", "plan.approved", "plan.checklist"],
    mode: "agent",
  },
  build_refine: {
    label: "Build refinement",
    description:
      "Sent when the developer requests changes to the build output (follow-up on the same agent).",
    userTemplate: [
      `The developer requested changes to your implementation:`,
      `"""\n{{dev.message}}\n"""`,
      `Update the code accordingly, commit and push to the same branch.`,
    ].join("\n"),
    internalBlocks: [],
    variables: ["dev.message"],
    mode: "agent",
  },
  pipeline_fix: pipelineFixTemplate,
  review: {
    label: "AI review",
    description:
      "Sent to the review agent to analyse the MR diff and post inline comments.",
    // Role framing lives in the editable body (matching resolve's pattern,
    // AGENTS §3.2): the user can read, tune or replace it — the locked
    // blocks carry no "who you are" prose that would silently override
    // their edit. The locked contract keeps the review rules + the
    // schema-generated directive.
    userTemplate: [
      `You are a senior engineer reviewing a merge request for {{task.type}} {{task.key}}.`,
      ``,
      `{{dev.message}}`,
    ].join("\n"),
    internalBlocks: [
      {
        kind: "contract",
        text: [
          `Review the diff below.`,
          `Only flag genuine issues (bugs, correctness, security, meaningful maintainability). If none, return [].`,
          ``,
          // the schema-generated directive (step 05) — the review response is
          // an ARRAY, so the directive carries the "array" shape
          AgentOutputError.directive(REVIEW_COMMENTS_JSON_SCHEMA, "array"),
        ].join("\n"),
      },
      { kind: "data", text: `Ticket context:\n{{task.summary}}\n\nPRD:\n{{task.prd}}` },
      { kind: "data", text: `Diff:\n{{mr.diff}}` },
    ],
    variables: ["dev.message", "task.key", "task.type", "task.summary", "task.prd", "mr.diff"],
    mode: "agent",
  },
  resolve: resolveTemplate,
};
