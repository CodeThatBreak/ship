import type { JsonataPathOption, UpstreamVarSource, VarGroup } from './types';

/**
 * Resolves a known-shape JSONata mapping expression to a friendly source
 * description (`nodes.build.output.plan` → "Build · output.plan") and the
 * source field's declared type. Known shapes: `nodes.<key>.output.<field>`,
 * `task.<field>`, `trigger.payload.<field>`, `flow.*` / `repo.*`. Anything
 * else (arbitrary JSONata) resolves to null — the caller shows the raw
 * expression as a custom mapping.
 */
export function resolveMapExpr(
  expr: string,
  opts: {
    upstream?: UpstreamVarSource[];
    taskFields?: { key: string; label?: string; type?: string }[];
    triggerFields?: { key: string; label?: string; type?: string }[];
  } = {}
): { source: string; type?: string } | null {
  const s = expr.trim();
  let m = /^nodes\.([A-Za-z0-9_]+)\.output\.(.+)$/.exec(s);
  if (m) {
    const [nodeKey, field] = [m[1], m[2]];
    const src = opts.upstream?.find(u => u.key === nodeKey);
    const f = src?.fields.find(x => x.name === field);
    return {
      source: src ? `${src.label} · output.${field}` : s,
      type: f?.type,
    };
  }
  m = /^task\.([A-Za-z0-9_]+)$/.exec(s);
  if (m) {
    const key = m[1];
    const f = opts.taskFields?.find(x => x.key === key);
    return { source: `Task · ${key}`, type: f?.type };
  }
  m = /^trigger\.payload\.([A-Za-z0-9_.]+)$/.exec(s);
  if (m) {
    const key = m[1];
    const f = opts.triggerFields?.find(x => x.key === key);
    return { source: `Trigger payload · ${key}`, type: f?.type };
  }
  m = /^(flow|repo)\.([A-Za-z0-9_]+)$/.exec(s);
  if (m) {
    const [kind, key] = [m[1], m[2]];
    return { source: `${kind === 'flow' ? 'Flow' : 'Repo'} · ${key}` };
  }
  return null;
}

export function stripBraces(ref: string): string {
  return ref.replace(/^\{\{/, '').replace(/\}\}$/, '');
}

/** Groups' fields as raw JSONata paths — for the expression boxes (the
 *  `{{...}}` wrapper is prompt syntax, not JSONata). */
export function asJsonataGroups(groups: VarGroup[]): VarGroup[] {
  return groups.map(g => ({
    ...g,
    fields: g.fields.map(f => ({ ...f, insert: stripBraces(f.insert) })),
  }));
}

/**
 * The grouped vocabulary → the flat autocomplete list the expression boxes
 * (ConditionBuilder / ExpressionInput) offer as you type.
 */
export function jsonataPathOptions(groups: VarGroup[]): JsonataPathOption[] {
  return asJsonataGroups(groups).flatMap(g =>
    g.fields.map(f => ({
      path: f.insert,
      group: g.title,
      type: f.type,
      description: f.description,
    }))
  );
}
