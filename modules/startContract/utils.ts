import { FORM_FIELD_TYPES } from '@/constants/formFieldTypes';
import { StartContractConfigSchema } from './schemas';
import type { StartContractField, StartContractValidationResult, StartFieldType } from './types';

/** Prefer recorded values, then authored defaults, then an empty form value. */
export function prefillStartContractValues(
  fields: StartContractField[],
  recorded?: Record<string, unknown> | null
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const field of fields) {
    const value = recorded?.[field.key];
    out[field.key] = hasStartValue(value) ? value : hasStartValue(field.default) ? field.default : '';
  }
  return out;
}

export function hasStartValue(value: unknown): boolean {
  return value !== undefined && value !== null && value !== '';
}

/** A DECLARED start contract that does not satisfy the schema (T28). Thrown
 *  by {@link parseStartContract} so a malformed contract fails loudly at its
 *  authoritative gates (the start node's run, flow creation) instead of
 *  silently disabling validation. Auxiliary readers (boot loader, client
 *  dialog, graph/preview surfaces) catch this and degrade to no contract —
 *  the run gate still refuses the flow. */
export class InvalidStartContractError extends Error {
  readonly issues: readonly string[];

  constructor(issues: readonly string[]) {
    const first = issues[0];
    super(`invalid start contract. ${first ?? 'the declared contract did not satisfy its schema'}`);
    this.name = 'InvalidStartContractError';
    this.issues = issues;
  }
}

/**
 * Parse the contract off a start node config.
 *
 *  - config absent / not an object → none declared (`[]`) — most node configs
 *    carry no start contract at all, including other kinds' knob configs
 *  - config declared but schema-invalid → throws {@link InvalidStartContractError}
 *    (T28): a malformed contract must not silently disable validation
 */
export function parseStartContract(config: unknown): StartContractField[] {
  if (!config || typeof config !== 'object') return [];
  const parsed = StartContractConfigSchema.safeParse(config);
  if (parsed.success) return parsed.data.contract;
  const issue = parsed.error.issues[0];
  const where = issue?.path?.length ? ` (${issue.path.join('.')})` : '';
  throw new InvalidStartContractError([`${where ? where.trim() : ''} ${issue?.message ?? 'invalid'}`.trim()]);
}

/** Loud checks for the linter (template save/import): readable, one per problem. */
export function lintStartContract(config: unknown, where: string): string[] {
  if (!config || typeof config !== 'object' || !('contract' in (config as Record<string, unknown>))) return [];
  const parsed = StartContractConfigSchema.safeParse(config);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return [
      `${where}: invalid start contract${issue?.path?.length ? ` (${issue.path.join('.')})` : ''}. ${issue?.message ?? 'invalid'}`,
    ];
  }
  const problems: string[] = [];
  const seen = new Set<string>();
  for (const field of parsed.data.contract) {
    if (seen.has(field.key)) problems.push(`${where}: duplicate start contract field "${field.key}"`);
    seen.add(field.key);
  }
  return problems;
}

/** The JSON-Schema-shaped contract (same object serves as input and output). */
export function startContractJsonSchema(fields: StartContractField[]): unknown {
  const properties: Record<string, unknown> = {};
  const required: string[] = [];
  for (const field of fields) {
    properties[field.key] = {
      type: field.type,
      ...(field.label ? { description: field.label } : {}),
    };
    if (field.required) required.push(field.key);
  }
  return { type: 'object', properties, ...(required.length ? { required } : {}) };
}

/**
 * Validate a provided payload against the contract. Light coercion applies to
 * string values (the trigger form sends text): numeric strings become numbers,
 * "true"/"false" booleans, and JSON text becomes objects/arrays — a webhook
 * sending proper JSON is untouched by this. Strict on shape: unknown fields
 * are rejected, so the payload really is of that contract.
 */
export function validateAgainstContract(fields: StartContractField[], values: unknown): StartContractValidationResult {
  const provided: Record<string, unknown> =
    values && typeof values === 'object' && !Array.isArray(values) ? { ...(values as Record<string, unknown>) } : {};
  const out: Record<string, unknown> = {};
  for (const field of fields) {
    let value = provided[field.key];
    delete provided[field.key];
    if (!hasStartValue(value)) value = field.default;
    if (!hasStartValue(value)) {
      if (field.required) {
        return {
          ok: false,
          fieldKey: field.key,
          error: `missing required value "${field.key}"`,
        };
      }
      continue;
    }
    value = coerce(value, field.type);
    if (!typeMatches(value, field.type)) {
      return {
        ok: false,
        fieldKey: field.key,
        error: `"${field.key}" must be a ${field.type} (got ${typeof value === 'object' ? (Array.isArray(value) ? 'array' : 'object') : typeof value})`,
      };
    }
    out[field.key] = value;
  }
  const extra = Object.keys(provided);
  if (extra.length) {
    return {
      ok: false,
      error: `payload carries fields outside the contract: ${extra.join(', ')}`,
    };
  }
  return { ok: true, values: out };
}

function coerce(value: unknown, type: StartFieldType): unknown {
  if (typeof value !== 'string') return value;
  if (type === FORM_FIELD_TYPES.NUMBER) {
    const number = Number(value);
    return Number.isNaN(number) ? value : number;
  }
  if (type === FORM_FIELD_TYPES.BOOLEAN) {
    if (value === 'true') return true;
    if (value === 'false') return false;
    return value;
  }
  if (type === FORM_FIELD_TYPES.OBJECT || type === FORM_FIELD_TYPES.ARRAY) {
    try {
      return JSON.parse(value);
    } catch {
      return value;
    }
  }
  return value;
}

function typeMatches(value: unknown, type: StartFieldType): boolean {
  switch (type) {
    case FORM_FIELD_TYPES.STRING:
      return typeof value === 'string';
    case FORM_FIELD_TYPES.NUMBER:
      return typeof value === 'number' && Number.isFinite(value);
    case FORM_FIELD_TYPES.BOOLEAN:
      return typeof value === 'boolean';
    case FORM_FIELD_TYPES.OBJECT:
      return typeof value === 'object' && value !== null && !Array.isArray(value);
    case FORM_FIELD_TYPES.ARRAY:
      return Array.isArray(value);
  }
}
