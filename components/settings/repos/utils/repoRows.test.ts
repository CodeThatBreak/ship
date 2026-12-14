import { describe, expect, it } from 'vitest';
import type { Repo } from '@/components/settings/context';
import { matchesRepoSearch, visibleRepos } from './repoRows';

const baseRepo: Repo = {
  id: 'r1',
  name: 'payments-api',
  cloudUrl: 'https://gitlab.company.com/group/payments-api',
  localPath: '/Users/dev/work/payments-api',
  defaultBranch: 'main',
  useWorktrees: true,
  installCommand: null,
  skipInstall: false,
  syncPaths: null,
  sharedDirs: null,
  setupCommand: null,
  worktreeTimeoutMs: null,
};

const cloudOnlyRepo: Repo = {
  ...baseRepo,
  id: 'r2',
  name: 'docs-site',
  cloudUrl: 'https://gitlab.company.com/group/docs-site',
  localPath: null,
  defaultBranch: 'develop',
};

describe('matchesRepoSearch', () => {
  it('matches every row for an empty query', () => {
    expect(matchesRepoSearch(baseRepo, '')).toBe(true);
    expect(matchesRepoSearch(cloudOnlyRepo, '   ')).toBe(true);
  });

  it('matches case-insensitively across the displayed values', () => {
    expect(matchesRepoSearch(baseRepo, 'PAYMENTS')).toBe(true);
    expect(matchesRepoSearch(baseRepo, 'gitlab.company.com')).toBe(true);
    expect(matchesRepoSearch(baseRepo, 'users/dev/work')).toBe(true);
    expect(matchesRepoSearch(cloudOnlyRepo, 'develop')).toBe(true);
  });

  it('does not match a query outside the displayed values', () => {
    expect(matchesRepoSearch(baseRepo, 'no-such-repo')).toBe(false);
    expect(matchesRepoSearch(cloudOnlyRepo, 'work/payments')).toBe(false);
  });
});

describe('visibleRepos', () => {
  it('filters by search and preserves the server order', () => {
    const rows = [cloudOnlyRepo, baseRepo];
    expect(visibleRepos(rows, '')).toEqual(rows);
    expect(visibleRepos(rows, 'payments')).toEqual([baseRepo]);
    expect(visibleRepos(rows, 'gitlab')).toEqual(rows);
  });
});
