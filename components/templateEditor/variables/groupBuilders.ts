import { resolveMapExpr } from './jsonata';
import type { UpstreamVarSource, VarField, VarGroup } from './types';
import { FLOW_REPO_FIELDS, mergeUpstreamFields } from './upstream';

/**
 * Assembles the full popover vocabulary. Order follows the mental model:
 * my inputs → task context → upstream nodes → trigger payload.
 */
export function buildVarGroups(opts: {
  taskFields?: { key: string; label?: string; type?: string }[];
  triggerFields?: { key: string; label?: string; type?: string }[];
  upstream?: UpstreamVarSource[];
  /** this node's `inputMap` (Phase 4): `{field: "<JSONata>"}` mappings the
   *  engine overlays on the inherited merge at run time — "My inputs" shows
   *  the effective input, each mapped field's origin annotated in its
   *  description ("mapped: Build · output.plan"). */
  inputMap?: Record<string, unknown>;
}): VarGroup[] {
  const groups: VarGroup[] = [];

  // inputs — the parents' merged published fields, addressed logically, with
  // the node's inputMap mappings overlaid (mapped fields win at run time,
  // so they win here too)
  const upstream = opts.upstream ?? [];
  const inherited = mergeUpstreamFields(upstream);
  const mapEntries = Object.entries(opts.inputMap ?? {}).filter(
    ([, v]) => typeof v === 'string' && (v as string).trim()
  ) as [string, string][];
  if (inherited.length || mapEntries.length) {
    const originOf = new Map<string, string>();
    for (const [field, expr] of mapEntries) {
      const res = resolveMapExpr(expr, {
        upstream,
        taskFields: opts.taskFields,
        triggerFields: opts.triggerFields,
      });
      originOf.set(field, res?.source ?? expr);
    }
    const fields: VarField[] = inherited
      .filter(f => !originOf.has(f.name))
      .map(f => ({
        name: f.name,
        type: f.type,
        description: f.from.length > 1 ? `inherited from ${f.from.join(' + ')}` : undefined,
        insert: `{{input.${f.name}}}`,
      }));
    for (const [field, source] of originOf) {
      fields.push({
        name: field,
        type: resolveMapExpr(mapEntries.find(([k]) => k === field)?.[1] ?? '', {
          upstream,
          taskFields: opts.taskFields,
          triggerFields: opts.triggerFields,
        })?.type,
        description: `mapped: ${source}`,
        insert: `{{input.${field}}}`,
      });
    }
    const origin = [
      upstream.length ? `merged from ${upstream.map(s => s.label).join(' + ')}` : null,
      mapEntries.length ? `${mapEntries.length} mapped` : null,
    ]
      .filter(Boolean)
      .join(' · ');
    groups.push({
      id: 'inputs',
      title: 'My inputs',
      origin: origin || undefined,
      fields,
    });
  }

  // task, the flow's task context, available to every node with no wiring
  const taskFields = opts.taskFields ?? [];
  if (taskFields.length) {
    groups.push({
      id: 'task',
      title: 'Task',
      origin: "the flow's task, no wiring needed",
      fields: taskFields.map(f => ({
        name: f.key,
        type: f.type,
        description: f.label && f.label !== f.key ? f.label : undefined,
        insert: `{{task.${f.key}}}`,
      })),
    });
  }

  // upstream — one header per node, its contract's typed fields
  for (const src of upstream) {
    if (!src.fields.length) continue;
    groups.push({
      id: 'upstream',
      title: `Upstream: ${src.label}`,
      origin: src.key !== src.label ? src.key : undefined,
      fields: src.fields.map(f => ({
        name: f.name,
        type: f.type,
        insert: `{{nodes.${src.key}.output.${f.name}}}`,
      })),
    });
  }

  // trigger — the flow's start payload (the start node's contract fields)
  const triggerFields = opts.triggerFields ?? [];
  if (triggerFields.length) {
    groups.push({
      id: 'trigger',
      title: 'Trigger payload',
      origin: 'what starts the flow',
      fields: triggerFields.map(f => ({
        name: f.key,
        type: f.type,
        description: f.label && f.label !== f.key ? f.label : undefined,
        insert: `{{trigger.payload.${f.key}}}`,
      })),
    });
  }

  return groups;
}

/**
 * Search across the vocabulary: fields match flat (name, description or
 * group title), while the group structure survives — headers render only
 * when the group has a matching field.
 */
export function filterVarGroups(groups: VarGroup[], query: string): VarGroup[] {
  const q = query.trim().toLowerCase();
  if (!q) return groups.filter(g => g.fields.length > 0);
  return groups
    .map(g => ({
      ...g,
      fields: g.fields.filter(
        f =>
          f.name.toLowerCase().includes(q) ||
          (f.description ?? '').toLowerCase().includes(q) ||
          g.title.toLowerCase().includes(q)
      ),
    }))
    .filter(g => g.fields.length > 0);
}

/**
 * The http `response_map` vocabulary — that expression evaluates against the
 * raw response object (`{status, ok, body, headers}`), not the flow context.
 */
export function httpResponseVarGroups(): VarGroup[] {
  return [
    {
      id: 'upstream',
      title: 'Response',
      origin: 'the raw HTTP response',
      fields: [
        { name: 'status', type: 'number', insert: 'status' },
        { name: 'ok', type: 'boolean', insert: 'ok' },
        { name: 'body', type: 'object', insert: 'body' },
        { name: 'headers', type: 'object', insert: 'headers' },
      ],
    },
  ];
}

/**
 * The flow/repo roots as a vocabulary group — conditions and pass-map
 * expressions evaluate against the whole flow context (not a node's input),
 * so `flow.*` / `repo.*` are addressable and offered beside the task/upstream
 * groups. Note the "My inputs" group does NOT apply there (the context map
 * has no `input` root — that's a per-node runtime concept).
 */
export function flowRepoVarGroups(): VarGroup[] {
  return [
    {
      id: 'trigger',
      title: 'Flow & repo',
      origin: "the run's flow context",
      fields: FLOW_REPO_FIELDS.map(f => ({
        name: f.path,
        type: f.type,
        insert: `{{${f.path}}}`,
      })),
    },
  ];
}

/**
 * The condition/pass vocabulary for a node's expression editors (Phase 5):
 * the node's groups minus "My inputs" (the flow context map has no `input`
 * root — conditions see task / upstream / trigger / flow / repo), plus the
 * flow & repo group.
 */
export function conditionVarGroups(groups: VarGroup[]): VarGroup[] {
  return [...groups.filter(g => g.id !== 'inputs'), ...flowRepoVarGroups()];
}

/**
 * The delivery-filter vocabulary: the delivery body's contract fields as
 * `payload.*` (the start node's contract defines what a delivery carries),
 * beside the free-typed `headers.*` paths the field picker's input covers.
 */
export function deliveryVarGroups(triggerFields: { key: string; label?: string; type?: string }[]): VarGroup[] {
  if (!triggerFields.length) return [];
  return [
    {
      id: 'payload',
      title: 'Payload',
      origin: 'the delivery body',
      fields: triggerFields.map(f => ({
        name: f.key,
        type: f.type,
        description: f.label && f.label !== f.key ? f.label : undefined,
        insert: `payload.${f.key}`,
      })),
    },
  ];
}
