import type { UpstreamVarSource } from './types';

/**
 * The connected parents' published fields merged by name — the same merge the
 * engine's implicit inheritance does (`inheritedInput`: every `next`-edge
 * parent's output merged, last wins). `from` lists every parent publishing
 * the field; two entries is the silent-collision case the Inputs tab badges.
 */
export function mergeUpstreamFields(upstream: UpstreamVarSource[]): { name: string; type?: string; from: string[] }[] {
  const byName = new Map<string, { type?: string; from: string[] }>();
  for (const src of upstream) {
    for (const f of src.fields) {
      const hit = byName.get(f.name);
      if (hit) {
        if (!hit.from.includes(src.label)) hit.from.push(src.label);
      } else {
        byName.set(f.name, { type: f.type, from: [src.label] });
      }
    }
  }
  return [...byName.entries()].map(([name, f]) => ({
    name,
    type: f.type,
    from: f.from,
  }));
}

/** The `flow.*` / `repo.*` context fields — the two fixed roots of the
 *  context universe that no contract declares. The Inputs tab's mapping
 *  source picker offers them as their own group. */
export const FLOW_REPO_FIELDS: { path: string; label: string; type: string }[] = [
  { path: 'flow.mr_url', label: 'MR url', type: 'string' },
  { path: 'flow.mr_branch', label: 'MR branch', type: 'string' },
  { path: 'flow.mr_iid', label: 'MR iid', type: 'number' },
  { path: 'repo.cloud_url', label: 'Repo cloud url', type: 'string' },
  { path: 'repo.local_path', label: 'Repo local path', type: 'string' },
];
