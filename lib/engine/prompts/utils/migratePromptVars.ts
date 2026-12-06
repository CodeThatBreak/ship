import "server-only";

/**
 * One-time rewrite of built-in prompt variable tokens (doc §4 of
 * docs/engine-overhaul/prompt-mechanism.md): `{{old_name}}` → canonical
 * dotted name, applied to stored prompt bodies (config `prompt_body` /
 * `prompt` / `fix_prompt_body` / `question`) by
 * `scripts/migrate-prompt-vars.mjs`. There is no runtime alias map — after
 * the rename ships, old names are simply unregistered (§3.5).
 *
 * Scope subtlety: the flat rewrite covers ONLY the flat built-in
 * PromptLibrary variables. Flow-context refs (`{{task.summary}}`,
 * `{{nodes.x.output.y}}`, `{{input.*}}`, `{{secrets.*}}`, …) are a different
 * universe and are ALREADY canonical — none of the old flat names contains a
 * dot, so the rewrite matches dot-less tokens only and every other dotted
 * ref is left alone (the regex cannot even match across the dot). The one
 * dotted exception is `{{task.prd}}` (see `PROMPT_VAR_DOTTED_RENAMES`),
 * rewritten as an exact-token literal.
 */

export const PROMPT_VAR_RENAMES: Readonly<Record<string, string>> = {
  ticket: "task.context",
  ticket_type: "task.type",
  ticket_key: "task.key",
  ticket_summary: "task.summary",
  ticket_prd: "task.context",
  dev_instructions: "dev.message",
  guidance: "dev.message",
  feedback: "dev.message",
  context: "plan.context",
  plan: "plan.approved",
  checklist: "plan.checklist",
  branch: "run.branch",
  mode: "run.mode",
  diff: "mr.diff",
  comments: "mr.comments",
  logs: "ci.logs",
  pipelineId: "ci.pipelineId",
  contract: "engine.contract",
  setup_note: "run.setupNote",
};

/**
 * Dotted renames, applied as exact-token literal rewrites (the flat token
 * regex above cannot match across the dot — that stays a safety invariant).
 * `task.prd` was retired when the jira provider stopped splitting a PRD out
 * of the description: the whole description now rides the fenced
 * `{{task.context}}` block, so a stored `{{task.prd}}` ref migrates there.
 */
export const PROMPT_VAR_DOTTED_RENAMES: Readonly<Record<string, string>> = {
  "task.prd": "task.context",
};

/**
 * `{{instructions}}` is context-dependent, unlike every other old name: on
 * review/resolve/plan bodies it was the developer's extra focus
 * (`dev.message`), but on `build` bodies it was the ENGINE-computed
 * implementation directive (`run.implementNote` — the same slot
 * `pipeline_fix`'s rules carry as `run.checkoutNote`). Callers that know
 * the row's node kind pass the right target; the default is the developer
 * meaning.
 */
export type InstructionsRenameTarget = "dev.message" | "run.implementNote";

const CONTEXT_RENAMES: Readonly<Record<InstructionsRenameTarget, string>> = {
  "dev.message": "dev.message",
  "run.implementNote": "run.implementNote",
};

/** Options for {@link migratePromptVarsText}. */
export interface MigratePromptVarsOptions {
  /** What a bare `{{instructions}}` token means in this text (see above). */
  instructionsTo?: InstructionsRenameTarget;
}

/**
 * Matches a flat `{{name}}` token with optional inner whitespace. The name
 * pattern excludes dots, so dotted refs (`{{task.summary}}`, `{{nodes.*}}`)
 * never match: after the flat prefix the engine requires the closing braces,
 * and the `.` fails that match with no alternative path.
 */
const PROMPT_VAR_TOKEN = /\{\{\s*([A-Za-z_][A-Za-z0-9_]*)\s*\}\}/g;

/** An exact dotted token from {@link PROMPT_VAR_DOTTED_RENAMES}, e.g. `{{task.prd}}`. */
const dottedTokenPattern = (name: string): RegExp => new RegExp(`\\{\\{\\s*${name.replace(/\./g, "\\.")}\\s*\\}\\}`, "g");

/**
 * Rewrite every old built-in token in `text` to its canonical dotted name.
 * Returns `null` when nothing changed, so callers skip the write — that
 * makes idempotency structural (a second pass over already-migrated text
 * finds no old tokens and returns null again).
 */
export function migratePromptVarsText(
  text: string,
  opts?: MigratePromptVarsOptions,
): string | null {
  const instructionsTo = CONTEXT_RENAMES[opts?.instructionsTo ?? "dev.message"];
  let changed = false;
  let out = text.replace(PROMPT_VAR_TOKEN, (token, name: string) => {
    const canonical = name === "instructions" ? instructionsTo : PROMPT_VAR_RENAMES[name];
    if (canonical === undefined) {
      return token;
    }
    changed = true;
    return `{{${canonical}}}`;
  });
  for (const [oldName, canonical] of Object.entries(PROMPT_VAR_DOTTED_RENAMES)) {
    out = out.replace(dottedTokenPattern(oldName), () => {
      changed = true;
      return `{{${canonical}}}`;
    });
  }
  return changed ? out : null;
}
