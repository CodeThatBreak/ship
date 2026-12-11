/**
 * Types for the task field-mapping domain (`docs/canonical-task-fields-plan.md`).
 *
 * Client-safe: consumed by the settings editor (client) and the engine's
 * mapping service (server). No `server-only`, no `lib/` imports.
 */

/** The three task fields users can map with pattern rules. */
export type TaskFieldKind = 'status' | 'priority' | 'issueType';

/**
 * One ordered mapping rule: `pattern` matches the provider's verbatim label
 * case-insensitively as a substring — `|`-separated parts are alternatives,
 * each matched as a substring (`done|merged` matches either word), so
 * transcribed regex tables stay verbatim rule data. A later `/regex/` syntax
 * upgrade keeps this stored shape. `target` is the canonical value a match
 * resolves to. `target` is typed as a plain string here so this module
 * stays decoupled from the canonical vocabularies; the Zod schemas
 * (`schemas.ts`) narrow it to the closed per-kind set at the boundary.
 */
export interface TaskMappingRule {
  pattern: string;
  target: string;
}

/**
 * Rules per field kind, keyed by `TaskFieldKind`. A keyed `Record` was chosen
 * over a three-property object because every consumer iterates or indexes by
 * kind (mapping service, settings editor) — one key shape keeps the two
 * interchangeable. Order inside each array is significant: first match wins.
 */
export type TaskFieldMappingConfig = Record<TaskFieldKind, TaskMappingRule[]>;

/**
 * Narrow structural input for label scans — any object exposing the three
 * verbatim provider labels (a `LiveTask`, a `Task` row, a preview fixture).
 * Deliberately NOT a full `LiveTask` import, so this module stays client-safe.
 */
export interface TaskLabelSource {
  status?: string | null;
  priority?: string | null;
  issueType?: string | null;
}
