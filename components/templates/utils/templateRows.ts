import { FLOW_TRIGGER_TYPE } from '@/components/templateEditor/constants/editorCopy';
import type { TemplateRow } from '../types';

/** Runtime trigger label for one template row (shared by the column and search). */
export function templateTriggerLabel(t: TemplateRow): string {
  return FLOW_TRIGGER_TYPE[String(t.trigger?.type ?? 'manual')] ?? 'manual / webhook';
}

/** Default order: built-in starters pinned first, newest within each group. */
export function sortTemplates(rows: readonly TemplateRow[]): TemplateRow[] {
  return [...rows].sort((a, b) => {
    const rank = (t: TemplateRow) => (t.isBuiltin ? 0 : 1);
    if (rank(a) !== rank(b)) return rank(a) - rank(b);
    return b.updatedAt.localeCompare(a.updatedAt);
  });
}

/** Case-insensitive search across the values the gallery's columns show. */
export function matchesTemplateSearch(t: TemplateRow, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return [t.name, t.description ?? '', templateTriggerLabel(t), t.isBuiltin ? 'built-in' : 'custom'].some(value =>
    value.toLowerCase().includes(q)
  );
}
