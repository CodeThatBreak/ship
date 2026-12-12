import type { Repo } from '@/components/settings/context';

/** Case-insensitive search across the values the repositories columns show. */
export function matchesRepoSearch(r: Repo, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return [r.name, r.cloudUrl, r.localPath ?? '', r.defaultBranch].some(value => value.toLowerCase().includes(q));
}

/** The screen's visible rows: search-filtered, server order (name asc) preserved. */
export function visibleRepos(rows: readonly Repo[], search: string): Repo[] {
  return rows.filter(r => matchesRepoSearch(r, search));
}
