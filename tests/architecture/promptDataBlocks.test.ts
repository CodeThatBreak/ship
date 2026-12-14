/**
 * Architecture (import-based, `promptVarsRegistered.test.ts` pattern): the
 * run-data selection structural invariants (run-data-selection.md §3.1/§3.2/§7)
 * checked against the real template objects and the node registry, not a file
 * grep, so the invariants cannot drift from what actually ships.
 *
 * Pinned here:
 *   - block ids are unique within each template;
 *   - only `data`-kind blocks carry `id`/`notice` — the excludable marker is
 *     data-only (§3.2);
 *   - every id'd block carries a non-empty `notice` — no silent ids (§3.1);
 *   - for each data-block kind the `excluded_data_blocks` configSchema enum
 *     equals BOTH the kind's constants list (`*_DATA_BLOCK_IDS`) and the
 *     template's id'd blocks (the shared-constants structural pin, §3.1) —
 *     reached through the node registry (`nodeRegistry.get(...).configSchema`),
 *     the same lazy-builtins path `nodeConfigValidation.test.ts` uses;
 *   - every `gate:` is a `key=value` string whose key is a configSchema key or
 *     a `data.<id>` of the template's own id'd blocks (D2) — and no v1 family
 *     ships a gate; the validator is exercised with synthetic gates so a
 *     future bad one is caught.
 */
import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { DEFAULT_PROMPT_TEMPLATES } from '@/lib/engine/prompts/promptDefaults';
import { nodeRegistry } from '@/lib/engine/nodes/registry';
import { NODE_KEYS } from '@/lib/engine/constants/nodeKeys';
import { PLAN_DATA_BLOCK_IDS } from '@/lib/engine/nodes/kinds/plan/constants/dataBlocks';
import { PIPELINE_DATA_BLOCK_IDS } from '@/lib/engine/nodes/kinds/pipeline/constants/dataBlocks';
import { REVIEW_DATA_BLOCK_IDS } from '@/lib/engine/nodes/kinds/review/constants/dataBlocks';
import { RESOLVE_DATA_BLOCK_IDS } from '@/lib/engine/nodes/kinds/resolve/constants/dataBlocks';

/** The gate's derived-block-state key prefix (`data.<id>` — §3.2). */
const GATE_DATA_PREFIX = 'data.';

/** The run-data selection knob's configSchema key (run-data-selection.md §3.1). */
const EXCLUDED_DATA_BLOCKS_KEY = 'excluded_data_blocks';

/** The template's id'd data blocks, in template order — the excludable set. */
const iddIds = (templateKey: string): string[] => {
  const tpl = DEFAULT_PROMPT_TEMPLATES[templateKey];
  if (!tpl) throw new Error(`template ${templateKey} must exist`);
  return tpl.internalBlocks.flatMap(b => (b.id != null ? [b.id] : []));
};

/** The kind's `configSchema` off the node registry (builtins register on first access). */
const configSchemaOf = (defKey: string): z.ZodTypeAny => nodeRegistry.get(defKey).configSchema;

/**
 * The `excluded_data_blocks` enum's ids off one kind's configSchema — zod v4
 * introspection of the `z.enum(<ids>).array().default([])` build:
 * ZodObject.shape → ZodDefault.unwrap() → ZodArray.element → ZodEnum.options.
 */
const excludedEnumIds = (configSchema: z.ZodTypeAny): readonly string[] => {
  const shape: unknown = (configSchema as { shape?: unknown }).shape;
  if (typeof shape !== 'object' || shape == null || !(EXCLUDED_DATA_BLOCKS_KEY in shape)) {
    throw new Error(`the kind's configSchema must carry ${EXCLUDED_DATA_BLOCKS_KEY}`);
  }
  const field = (shape as Record<string, unknown>)[EXCLUDED_DATA_BLOCKS_KEY];
  const unwrapped = (field as { unwrap?: () => { element?: { options?: unknown } } }).unwrap?.();
  const options: unknown = unwrapped?.element?.options;
  if (!Array.isArray(options)) {
    throw new Error(`${EXCLUDED_DATA_BLOCKS_KEY} is not an enum array on the configSchema`);
  }
  const ids = options.filter((v): v is string => typeof v === 'string');
  if (ids.length !== options.length) {
    throw new Error(`${EXCLUDED_DATA_BLOCKS_KEY} carries a non-string enum entry`);
  }
  return ids;
};

/** The configSchema's top-level keys — the config-key half of a gate's vocabulary (D2). */
const configSchemaKeys = (configSchema: z.ZodTypeAny): ReadonlySet<string> => {
  const shape: unknown = (configSchema as { shape?: unknown }).shape;
  if (typeof shape !== 'object' || shape == null) {
    throw new Error('the configSchema is not a ZodObject');
  }
  return new Set(Object.keys(shape as Record<string, unknown>));
};

/**
 * template key → the owning kind's node def key (the refine-only templates
 * run on their kind's own def, so a gate there validates against that kind's
 * configSchema too). `verify_fix` maps to the DECLARATIVE verify kind — its
 * defs resolve per template row, never a nodeRegistry builtin — so it is also
 * listed in DECLARATIVE_OWNED_TEMPLATES below.
 */
const TEMPLATE_DEF_KEYS: Record<string, string> = {
  plan: NODE_KEYS.PLAN,
  plan_refine: NODE_KEYS.PLAN,
  build: NODE_KEYS.BUILD,
  build_refine: NODE_KEYS.BUILD,
  pipeline_fix: NODE_KEYS.PIPELINE,
  verify_fix: 'verify',
  verify_agent: 'verify',
  verify_fix_agent: 'verify',
  review: NODE_KEYS.REVIEW,
  resolve: NODE_KEYS.RESOLVE,
};

/**
 * Templates owned by a DECLARATIVE kind: their defs resolve per template row
 * (`declarativeKindRegistry`), so `configSchemaOf` — which reaches defs
 * through `nodeRegistry` — cannot reach them statically. They ship no gates
 * (the shipped-gates test pins that), and the gate vocabulary check is the
 * only configSchema consumer — skipped there, loud if a gate ever ships.
 */
const DECLARATIVE_OWNED_TEMPLATES: ReadonlySet<string> = new Set([
  'verify_fix',
  'verify_agent',
  'verify_fix_agent',
]);

/** The kinds whose templates ship id'd data blocks — def key, template key, shared constants. */
const DATA_BLOCK_KINDS: readonly { defKey: string; templateKey: string; ids: readonly string[] }[] = [
  { defKey: NODE_KEYS.PLAN, templateKey: 'plan', ids: PLAN_DATA_BLOCK_IDS },
  { defKey: NODE_KEYS.PIPELINE, templateKey: 'pipeline_fix', ids: PIPELINE_DATA_BLOCK_IDS },
  { defKey: NODE_KEYS.REVIEW, templateKey: 'review', ids: REVIEW_DATA_BLOCK_IDS },
  { defKey: NODE_KEYS.RESOLVE, templateKey: 'resolve', ids: RESOLVE_DATA_BLOCK_IDS },
];

/**
 * The D2 gate-key validator: a gate's key must be a `configSchema` key of the
 * owning kind or a `data.<id>` of the template's own id'd blocks; anything
 * else (or an unparseable `key=value`) is a problem. Returns null for a
 * valid gate — the same shape the shipped templates must satisfy.
 */
const gateProblem = (
  gate: string,
  configKeys: ReadonlySet<string>,
  blockIds: ReadonlySet<string>,
): string | null => {
  const eq = gate.indexOf('=');
  if (eq <= 0 || eq === gate.length - 1) return `unparseable gate '${gate}' — not key=value`;
  const key = gate.slice(0, eq);
  if (key.startsWith(GATE_DATA_PREFIX)) {
    const id = key.slice(GATE_DATA_PREFIX.length);
    return blockIds.has(id) ? null : `gate '${gate}' names data.${id} — not an id'd block of this template`;
  }
  return configKeys.has(key) ? null : `gate '${gate}' names '${key}' — not a configSchema key of this kind`;
};

describe('promptDataBlocks — run-data selection invariants (run-data-selection.md §7)', () => {
  it('block ids are unique within each template', () => {
    for (const key of Object.keys(DEFAULT_PROMPT_TEMPLATES)) {
      const ids = iddIds(key);
      expect([...new Set(ids)], `${key}: duplicate block ids`).toEqual(ids);
    }
  });

  it('only data-kind blocks carry id or notice — the excludable marker is data-only (§3.2)', () => {
    for (const [key, tpl] of Object.entries(DEFAULT_PROMPT_TEMPLATES)) {
      for (const block of tpl.internalBlocks) {
        if (block.kind !== 'data') {
          expect(block.id, `${key}: a ${block.kind} block carries an id`).toBeUndefined();
          expect(block.notice, `${key}: a ${block.kind} block carries a notice`).toBeUndefined();
        }
      }
    }
  });

  it('every id’d block carries a non-empty notice — no silent ids (§3.1)', () => {
    for (const [key, tpl] of Object.entries(DEFAULT_PROMPT_TEMPLATES)) {
      for (const block of tpl.internalBlocks) {
        if (block.id == null) continue;
        expect(block.notice, `${key}: id'd block ${block.id} carries no notice`).toBeDefined();
        expect(
          block.notice?.trim().length,
          `${key}: id'd block ${block.id} carries an empty notice`
        ).toBeGreaterThan(0);
      }
    }
  });

  for (const kind of DATA_BLOCK_KINDS) {
    it(`${kind.templateKey}: the configSchema enum equals the constants list AND the template's id'd blocks (§3.1)`, () => {
      // enum == constants, ordered — the two config-side authors of the ids
      expect(excludedEnumIds(configSchemaOf(kind.defKey)), `${kind.defKey}: enum drifted from constants`).toEqual([
        ...kind.ids,
      ]);
      // constants == the template's id'd data blocks, ordered — the shared
      // constants file is what keeps the schema and the template from drifting
      expect(kind.ids, `${kind.templateKey}: constants drifted from the template's blocks`).toEqual(
        iddIds(kind.templateKey)
      );
    });
  }

  it('the build kind — whose template carries no data blocks — declares no excluded_data_blocks key (§3.1)', () => {
    // the knob is kind-scoped, not template-scoped: plan_refine rides the
    // plan kind's def (which legitimately declares the key), so the pin is
    // the no-data-block KIND — build — declaring no key and rendering no field
    const shape = configSchemaKeys(configSchemaOf(NODE_KEYS.BUILD));
    expect(shape.has(EXCLUDED_DATA_BLOCKS_KEY), `build declares ${EXCLUDED_DATA_BLOCKS_KEY}`).toBe(false);
  });

  it('no v1 family ships a gate — the mechanism is available, unused (D4/D2)', () => {
    const gated: string[] = [];
    for (const [key, tpl] of Object.entries(DEFAULT_PROMPT_TEMPLATES)) {
      for (const block of tpl.internalBlocks) {
        if (block.gate != null) gated.push(`${key}: ${block.id ?? block.kind}`);
      }
    }
    expect(gated).toEqual([]);
  });

  it('every shipped gate key is a configSchema key or a data.<id> of its template (D2)', () => {
    // vacuous today (no v1 gate ships) but standing: a future gate is checked
    // by exactly the validator the synthetic exercises pin below
    const problems: string[] = [];
    for (const [key, tpl] of Object.entries(DEFAULT_PROMPT_TEMPLATES)) {
      const defKey = TEMPLATE_DEF_KEYS[key];
      if (!defKey) throw new Error(`template ${key} has no owning node def in the registry map`);
      if (DECLARATIVE_OWNED_TEMPLATES.has(key)) {
        // no static configSchema exists to validate a gate key against — a
        // declarative-owned template shipping one is a loud design need
        if (tpl.internalBlocks.some(b => b.gate != null)) {
          throw new Error(`template ${key} is owned by a declarative kind and ships a gate — no static configSchema to validate it against`);
        }
        continue;
      }
      const configKeys = configSchemaKeys(configSchemaOf(defKey));
      const blockIds = new Set(iddIds(key));
      for (const block of tpl.internalBlocks) {
        if (block.gate != null) {
          const problem = gateProblem(block.gate, configKeys, blockIds);
          if (problem) problems.push(`${key}: ${problem}`);
        }
      }
    }
    expect(problems).toEqual([]);
  });

  it('the gate validator catches synthetic bad gates and accepts structurally valid ones', () => {
    for (const kind of DATA_BLOCK_KINDS) {
      const configKeys = configSchemaKeys(configSchemaOf(kind.defKey));
      const blockIds = new Set(iddIds(kind.templateKey));
      // a config-key gate — valid against the kind's own schema
      expect(gateProblem(`${EXCLUDED_DATA_BLOCKS_KEY}=diff`, configKeys, blockIds)).toBeNull();
      // a data.<id> gate — valid against the template's own ids
      const firstId = kind.ids[0];
      if (!firstId) throw new Error(`kind ${kind.templateKey} must ship block ids`);
      expect(gateProblem(`${GATE_DATA_PREFIX}${firstId}=false`, configKeys, blockIds)).toBeNull();
      // bad gates an arch test must catch: unknown config key, unknown block
      // id, unparseable strings
      expect(gateProblem('mystery_knob=true', configKeys, blockIds)).toMatch(/not a configSchema key/);
      expect(gateProblem('data.not_a_block=false', configKeys, blockIds)).toMatch(/not an id'd block/);
      expect(gateProblem('noEqualsSign', configKeys, blockIds)).toMatch(/unparseable/);
      expect(gateProblem('=true', configKeys, blockIds)).toMatch(/unparseable/);
      expect(gateProblem('mode=', configKeys, blockIds)).toMatch(/unparseable/);
    }
  });
});
