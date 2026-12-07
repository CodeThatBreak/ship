import type { RepoSummary } from '@/types/tasks';

export function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

export function repoLabel(repo: RepoSummary): string {
  return `${repo.name} on ${hostOf(repo.cloudUrl)}`;
}
