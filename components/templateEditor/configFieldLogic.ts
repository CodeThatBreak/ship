/**
 * The config-field editing logic (Phase 2 → 6), extracted from
 * ConfigFieldRow.tsx: the field-key vocabularies that route a knob to its
 * bespoke editor, and the pure read/write helpers over the config object.
 * Pure module — the UI lives in `components/`, data hooks in `hooks/`.
 */
import { asJsonataGroups } from './variables/jsonata';
import { conditionVarGroups } from './variables/groupBuilders';
import type { VarGroup } from './variables/types';

/** One config knob, as the built-in and declarative kinds declare them —
 *  one ConfigFieldRow per knob. */
export interface ConfigFieldDef {
  key: string;
  label: string;
  type: string;
  help?: string;
  options?: { value: string; label: string; description?: string }[];
  optionIcons?: Record<string, string>;
  nullable?: boolean;
  min?: number;
  max?: number;
  step?: number;
}

/** config fields authored with the rich prompt editor ("@" variable popover)
 *  — `question` is the decision agent's prompt, `verify_prompt_body` the
 *  verify node's verification brief */
export const promptEditorKeys = new Set([
  'prompt',
  'prompt_body',
  'fix_prompt_body',
  'question',
  'verify_prompt_body',
]);

/** config knobs that carry {{...}} template refs — they get the "Variables ▾" picker */
export const freeTextFields = new Set([
  'prompt',
  'prompt_body',
  'fix_prompt_body',
  'question',
  'verify_prompt_body',
  'model',
  'url',
  'body',
]);

/**
 * The verify knobs the current `verify_mode` makes irrelevant — the config
 * forms hide them (the decision question's source-gating pattern). Agent mode
 * ignores `verify_command` (the verdict comes from the verification agent);
 * command mode has no verification agent, so the model and brief don't apply.
 * `output_schema` governs the `report` in BOTH modes and never hides.
 */
export const verifyModeHiddenFields = (verifyMode: string): ReadonlySet<string> => {
  if (verifyMode === 'agent') return new Set(['verify_command']);
  return new Set(['verify_model', 'verify_prompt_body']);
};

/** The one node-config key listing the run-data block ids the node omits
 *  from its prompt (run-data-selection.md §3.1) — the same generic key on
 *  every registry-template kind. */
export const EXCLUDED_DATA_BLOCKS_KEY = 'excluded_data_blocks';

/** The node's excluded data-block ids, read defensively over the config
 *  object (the run-data-selection §3.1 posture: unknown values bow out —
 *  a malformed config renders nothing omitted, never throws the editor). */
export const excludedDataBlockIdsOf = (config: Record<string, unknown> | undefined): string[] => {
  const value = config?.[EXCLUDED_DATA_BLOCKS_KEY];
  if (!Array.isArray(value)) return [];
  return value.filter((id): id is string => typeof id === 'string');
};

/** The http fields where `{{secrets.NAME}}` resolves (Phase 6) — they get the
 *  configured-secrets chip group under the input. */
export const secretFields = new Set(['url', 'headers', 'body']);

/** The declarative knobs whose `multi` options ARE the configured secret
 *  names (task 15, agent `secret_refs`) — the options mirror the secrets
 *  list API (GET /api/settings `secrets`, names only) instead of a static
 *  vocabulary, so they can never drift from what Settings actually has. */
export const secretRefFields = new Set(['secret_refs']);

/** The `secret_refs` multi options from the configured secret names —
 *  undefined when nothing is configured yet (the field renders its empty
 *  state; the help text points at Settings → secrets). */
export const secretRefOptions = (secretNames?: string[] | null): { value: string; label: string }[] | undefined =>
  secretNames?.length ? secretNames.map(name => ({ value: name, label: name })) : undefined;

/**
 * The node's vocabulary as the condition/expression editors' groups (Phase 5):
 * brace-stripped, minus "My inputs" (the flow context map has no `input`
 * root — conditions and pass maps see task / upstream / trigger / flow /
 * repo), plus the flow & repo group.
 */
export function condVarGroups(groups?: VarGroup[]): VarGroup[] {
  return asJsonataGroups(conditionVarGroups(groups ?? []));
}

/**
 * The companion key an editor writes alongside its compiled value — the
 * `ts_output` box stores the raw TypeScript members the author typed
 * (`<key>_ts`), so the box re-seeds to their source instead of the compiled
 * JSON Schema after a remount (format switches, tab switches, node changes).
 * An instance without an override falls back to the catalog def's companion
 * (the create dialog persists its box text on the def).
 */
export function companionTextOf(
  config: Record<string, unknown> | undefined,
  key: string,
  defaultValue?: unknown
): unknown {
  const own = config?.[`${key}_ts`];
  if (own !== undefined) return own;
  return (defaultValue as Record<string, unknown> | undefined)?.[`${key}_ts`];
}

/** The config object after one field edit: the written value plus any
 *  companion the editor carries along (undefined values drop out on
 *  persist — removing the override lets the catalog default apply). */
export function writeConfig(
  config: Record<string, unknown> | undefined,
  key: string,
  v: unknown,
  extra?: Record<string, unknown>
): Record<string, unknown> {
  return { ...(config ?? {}), ...extra, [key]: v };
}

/** The value a knob shows: the instance override, else the catalog/class default. */
export const effectiveConfigValue = (value: unknown, defaultValue: unknown): unknown =>
  value !== undefined ? value : defaultValue;

/** The value an inserted `{{...}}` ref lands on: appended after the current
 *  text (space-separated), or the ref alone when the field is empty. */
export function appendConfigRef(current: string, ref: string): string {
  return current ? (current.endsWith(' ') ? current : `${current} `) + ref : ref;
}

/** The placeholder hint for a knob's catalog/class default. */
export function describeDefault(v: unknown): string {
  if (v == null || v === '') return 'Use default';
  if (typeof v === 'string') return v.length > 60 ? `Default: ${v.slice(0, 60)}…` : `Default: ${v}`;
  return `Default: ${JSON.stringify(v)}`;
}
