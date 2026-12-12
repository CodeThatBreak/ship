/**
 * One declared prompt variable — the registry contract of
 * `docs/engine-overhaul/prompt-mechanism.md` §3.1. Templates reference vars
 * by `name`, nodes provide values keyed by `name`, and the UI renders
 * `label` / `description` / `group` from these same objects, so the three
 * relationships (template ↔ registry ↔ provider) can be enforced instead of
 * reviewed.
 *
 * P1 deviation from §3.1: the `resolve(ctx)` provider is NOT declared yet.
 * Value production stays in the per-node context builders until P2's strict
 * render lands; the provider field is added there (one provider per
 * variable, every node reusing it — no per-node re-derivations).
 */

/** The family prefix of a canonical dotted name (§3.2). */
export type PromptVarGroup = 'task' | 'mr' | 'run' | 'dev' | 'plan' | 'ci' | 'sb' | 'engine';

export interface PromptVarDef {
  /** Canonical dotted name, e.g. "task.context", "mr.diff", "dev.message". */
  name: string;
  /** Popover row title. */
  label: string;
  /** Popover row subtitle + hover: where the value comes from. */
  description: string;
  group: PromptVarGroup;
  /** Template assembly fails loudly (typed PromptVarError, P2) when unresolvable. */
  required: boolean;
  /** Rendered only inside locked blocks (e.g. {{engine.contract}}) — never offered in the popover. */
  internal: boolean;
}

/**
 * The client-safe UI projection of a var def (§3.7): what the popover rows,
 * the Variables section and the editor lint need. No `required` — that is a
 * run-time concern, not an authoring one.
 */
export interface PromptVarInfo {
  name: string;
  label: string;
  description: string;
  group: PromptVarGroup;
  internal: boolean;
}

/** Project a registry def to its UI shape (pure; registry module is client-safe). */
export function toPromptVarInfo(def: PromptVarDef): PromptVarInfo {
  return {
    name: def.name,
    label: def.label,
    description: def.description,
    group: def.group,
    internal: def.internal,
  };
}
