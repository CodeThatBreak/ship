import { isNodeKind, scopeOf } from '../../../constants';
import type { NodeRow } from '@/types/templates';

/** Default order: built-in SDLC nodes pinned first, newest within each group. */
export function sortNodes(rows: readonly NodeRow[]): NodeRow[] {
  return [...rows].sort((a, b) => {
    const rank = (n: NodeRow) => (n.isBuiltin ? 0 : 1);
    if (rank(a) !== rank(b)) return rank(a) - rank(b);
    return b.updatedAt.localeCompare(a.updatedAt);
  });
}

/** Case-insensitive search across the values the catalog's columns show. */
export function matchesNodeSearch(n: NodeRow, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return [n.name, n.description ?? '', isNodeKind(n.kind) ? n.kind : '', scopeOf(n)].some(value =>
    value.toLowerCase().includes(q)
  );
}

/** The catalog's visible rows: search-filtered, built-ins pinned first. */
export function visibleNodes(rows: readonly NodeRow[], search: string): NodeRow[] {
  return sortNodes(rows.filter(n => matchesNodeSearch(n, search)));
}
