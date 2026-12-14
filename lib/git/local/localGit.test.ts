import fs from 'fs';
import os from 'os';
import path from 'path';

import { describe, expect, it, vi } from 'vitest';

import { BaseRefNotFoundError } from '../errors/baseRefNotFoundError';
import { PushBranchError } from '../errors/pushBranchError';
import { LocalGit } from './localGit';
import { REMOTE_BRANCH_PROBE } from './types/index';
import type { GitCommandExecutor } from '../commandExecutor/gitCommandExecutor';
import { loggerSpies, resetLoggerSpies } from '@/tests/helpers/loggerMock';

vi.mock('@/lib/logging/logger', async () => {
  const { makeLoggerMock } = await import('@/tests/helpers/loggerMock');
  return { logger: makeLoggerMock(), moduleLogger: () => makeLoggerMock() };
});

type GitArgs = readonly string[];

type FakeGit = {
  run: ReturnType<typeof vi.fn>;
};

/**
 * Build a fake GitCommandExecutor that dispatches on the git subcommand+ref patterns
 * localBranchState issues (rev-parse / rev-list / diff), so tests can control
 * branch existence, base refs and remote sync without a real repo.
 */
function fakeGit(handlers: Record<string, (args: GitArgs) => string>): FakeGit {
  const lookup = (args: GitArgs): Promise<{ stdout: string; stderr: string }> => {
    for (const [pattern, handler] of Object.entries(handlers)) {
      if (args.includes(pattern)) {
        return Promise.resolve({ stdout: handler(args), stderr: '' });
      }
    }
    throw new Error(`git exited 128: ${args.join(' ')}`);
  };
  return { run: vi.fn(lookup) };
}

/** Command lines that must fail (non-zero exit). */
function failingFakeGit(failPatterns: string[], handlers: Record<string, (args: GitArgs) => string> = {}): FakeGit {
  const lookup = (args: GitArgs): Promise<{ stdout: string; stderr: string }> => {
    if (failPatterns.some(p => args.includes(p))) {
      throw new Error(`git exited 128: ${args.join(' ')}`);
    }
    for (const [pattern, handler] of Object.entries(handlers)) {
      if (args.includes(pattern)) {
        return Promise.resolve({ stdout: handler(args), stderr: '' });
      }
    }
    throw new Error(`git exited 128: ${args.join(' ')}`);
  };
  return { run: vi.fn(lookup) };
}

const BRANCH = 'feature/fix';
const ORIGIN_REF = `origin/${BRANCH}`;

/** happy-path dispatch: branch exists, base resolves to origin/main. */
const defaultHandlers = {
  main: () => 'abc123',
  'origin/main': () => 'def456',
  [BRANCH]: () => '111222',
  'origin/main..feature/fix': () => '',
  'feature/fix..origin/main': () => '',
  // both `diff` invocations share the range; only the parsed fields differ
  'origin/main...feature/fix': () => '',
};

describe('LocalGit.localBranchState — unpushedAhead (§6A push state)', () => {
  it('missing branch → none state with unpushedAhead = 0', async () => {
    const git = failingFakeGit([BRANCH]);
    const local = new LocalGit(git as unknown as GitCommandExecutor);
    const state = await local.localBranchState('/repo', BRANCH, 'main');
    expect(state.exists).toBe(false);
    expect(state.unpushedAhead).toBe(0);
    expect(state.pushed).toBe(false);
  });

  it('missing origin/<branch> ⇒ every branch commit is unpushed', async () => {
    const git = failingFakeGit([ORIGIN_REF], {
      ...defaultHandlers,
      // origin/feature/fix absent: does not exist; local branch commits ahead of base
      'origin/main..feature/fix': () => '4',
    });
    const local = new LocalGit(git as unknown as GitCommandExecutor);
    const state = await local.localBranchState('/repo', BRANCH, 'main');
    expect(state.exists).toBe(true);
    expect(state.pushed).toBe(false);
    expect(state.commitsAhead).toBe(4);
    expect(state.unpushedAhead).toBe(4);
  });

  it('tip equality (origin/<branch> current) ⇒ unpushedAhead = 0 even though pushed', async () => {
    // resolve D-R3 pin: after a correct origin-only tracked checkout
    // (lib/git/worktrees/worktrees.ts fallback), origin/<branch> exists at the local tip —
    // no spurious pre-run flush fires on an adopted branch
    const git = fakeGit({
      ...defaultHandlers,
      'origin/main..feature/fix': () => '2',
      [ORIGIN_REF]: () => '111222',
      // origin/<branch>..branch is empty: remote tip == local tip
      [`origin/${BRANCH}..${BRANCH}`]: () => '0',
    });
    const local = new LocalGit(git as unknown as GitCommandExecutor);
    const state = await local.localBranchState('/repo', BRANCH, 'main');
    expect(state.exists).toBe(true);
    expect(state.pushed).toBe(true);
    expect(state.unpushedAhead).toBe(0);
  });

  it('stale origin/<branch> behind the local tip ⇒ unpushedAhead > 0 while pushed exists', async () => {
    const git = fakeGit({
      ...defaultHandlers,
      'origin/main..feature/fix': () => '2',
      [ORIGIN_REF]: () => '999aaa',
      [`origin/${BRANCH}..${BRANCH}`]: () => '2',
    });
    const local = new LocalGit(git as unknown as GitCommandExecutor);
    const state = await local.localBranchState('/repo', BRANCH, 'main');
    expect(state.exists).toBe(true);
    expect(state.pushed).toBe(true);
    expect(state.unpushedAhead).toBe(2);
  });

  it('unpushedAhead is independent of commitsAhead against the base', async () => {
    const git = fakeGit({
      ...defaultHandlers,
      'origin/main..feature/fix': () => '5',
      [ORIGIN_REF]: () => '999aaa',
      [`origin/${BRANCH}..${BRANCH}`]: () => '3',
      [`feature/fix..origin/main`]: () => '1',
    });
    const local = new LocalGit(git as unknown as GitCommandExecutor);
    const state = await local.localBranchState('/repo', BRANCH, 'main');
    expect(state.commitsAhead).toBe(5);
    expect(state.commitsBehind).toBe(1);
    expect(state.unpushedAhead).toBe(3);
  });

  it('status-only probes skip the expensive diff payload', async () => {
    const git = fakeGit(defaultHandlers);
    const local = new LocalGit(git as unknown as GitCommandExecutor);
    const state = await local.localBranchState('/repo', BRANCH, 'main', { includeDiff: false });

    expect(state.exists).toBe(true);
    expect(state.raw).toBe('');
    expect(state.stat).toBe('');
    expect(git.run.mock.calls.some(([args]) => args.includes('diff'))).toBe(false);
  });

  it('branch exists but no base candidate resolves → typed BaseRefNotFoundError', async () => {
    const git = failingFakeGit(['origin/main', 'main', 'origin/master', 'master'], {
      [BRANCH]: () => '111222',
    });
    const local = new LocalGit(git as unknown as GitCommandExecutor);

    await expect(local.localBranchState('/repo', BRANCH, 'main')).rejects.toBeInstanceOf(BaseRefNotFoundError);
    await expect(local.localBranchState('/repo', BRANCH, 'main')).rejects.toMatchObject({
      configuredBranch: 'main',
      tried: ['origin/main', 'main', 'origin/master', 'master'],
    });
  });
});

describe('LocalGit.pushBranch — typed PushBranchError', () => {
  it('origin push fails with no repo URL → PushBranchError (no HTTPS fallback)', async () => {
    const git = fakeGit({});
    const local = new LocalGit(git as unknown as GitCommandExecutor);

    const promise = local.pushBranch('/repo', BRANCH);
    await expect(promise).rejects.toBeInstanceOf(PushBranchError);
    await expect(promise).rejects.toMatchObject({ branch: BRANCH, httpsFallbackAttempted: false });
    await expect(promise).rejects.toThrowError(/git push failed/);
  });

  it('HTTPS fallback exhausted → PushBranchError via https, without an error log', async () => {
    resetLoggerSpies();
    const git = fakeGit({});
    const local = new LocalGit(git as unknown as GitCommandExecutor);
    const resolver = async () => ({
      cloneUrl: 'https://oauth2:tok@gitlab.example.com/g/r.git',
      env: {},
      redactSecrets: ['tok'],
    });

    const promise = local.pushBranch('/repo', BRANCH, 'https://gitlab.example.com/g/r.git', resolver);
    await expect(promise).rejects.toBeInstanceOf(PushBranchError);
    await expect(promise).rejects.toMatchObject({ branch: BRANCH, httpsFallbackAttempted: true });
    await expect(promise).rejects.toThrowError(/could not push branch/);
    expect(loggerSpies.error).not.toHaveBeenCalled();
  });
});

describe('LocalGit.diffBranch — base ref resolution', () => {
  async function localCheckoutWithGitDir(): Promise<string> {
    const root = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'devflow-localgit-test-'));
    await fs.promises.mkdir(path.join(root, '.git'));
    return root;
  }

  it('explicit base that does not resolve → BaseRefNotFoundError, no diff issued', async () => {
    const root = await localCheckoutWithGitDir();
    try {
      const git = fakeGit({});
      const local = new LocalGit(git as unknown as GitCommandExecutor);

      await expect(
        local.diffBranch('flow-1', 'https://example.com/g/r.git', BRANCH, 'release/missing', root)
      ).rejects.toBeInstanceOf(BaseRefNotFoundError);
      expect(git.run.mock.calls.some(([args]) => args.includes('diff'))).toBe(false);
    } finally {
      await fs.promises.rm(root, { recursive: true, force: true });
    }
  });

  it('no base named and default ref missing → falls back to origin/master', async () => {
    const root = await localCheckoutWithGitDir();
    try {
      const git = failingFakeGit(['origin/main'], {
        'origin/master': () => 'def456',
        'origin/master...origin/feature/fix': () => '',
        [`origin/${BRANCH}`]: () => 'abc123',
      });
      const local = new LocalGit(git as unknown as GitCommandExecutor);

      const result = await local.diffBranch('flow-1', 'https://example.com/g/r.git', BRANCH, undefined, root);

      expect(result.headSha).toBe('abc123');
      expect(result.files).toEqual([]);
      expect(git.run.mock.calls.some(([args]) => args.includes('origin/master...origin/feature/fix'))).toBe(true);
    } finally {
      await fs.promises.rm(root, { recursive: true, force: true });
    }
  });
});

// ── T18: probeRemoteBranch typed outcomes ────────────────────────────────────

describe('LocalGit.probeRemoteBranch — exists / absent / fetch-failed (T18)', () => {
  /** Fake executor: fetch succeeds or throws `fetchError`; rev-parse resolves or throws. */
  const probeGit = (fetchError: Error | null, refResolves = true): FakeGit => ({
    run: vi.fn(async (args: GitArgs) => {
      if (args.includes('fetch')) {
        if (fetchError) throw fetchError;
        return { stdout: '', stderr: '' };
      }
      if (args.includes('rev-parse')) {
        if (!refResolves) throw new Error('fatal: Needed a single revision');
        return { stdout: 'abc123\n', stderr: '' };
      }
      throw new Error(`unexpected git args: ${args.join(' ')}`);
    }),
  });

  it('fetch lands and the ref resolves → EXISTS', async () => {
    const local = new LocalGit(probeGit(null) as unknown as GitCommandExecutor);
    await expect(local.probeRemoteBranch('/repo', BRANCH, '')).resolves.toEqual({ kind: REMOTE_BRANCH_PROBE.EXISTS });
  });

  it('fetches with an explicit refspec, so a narrow clone still materializes origin/<branch>', async () => {
    // a bare `fetch origin <branch>` writes only FETCH_HEAD on a narrow clone:
    // the probe would then answer ABSENT for a branch that is still on the
    // remote, and the push that asks would be skipped as "branch gone"
    const fake = probeGit(null);
    const local = new LocalGit(fake as unknown as GitCommandExecutor);

    await local.probeRemoteBranch('/repo', BRANCH, '');

    const fetchCall = fake.run.mock.calls.find(([args]) => args.includes('fetch'));
    expect(fetchCall?.[0]).toEqual([
      '-C',
      '/repo',
      'fetch',
      'origin',
      '--end-of-options',
      `+refs/heads/${BRANCH}:refs/remotes/origin/${BRANCH}`,
    ]);
  });

  it("git's couldn't-find-remote-ref signature → ABSENT (proven gone)", async () => {
    const local = new LocalGit(
      probeGit(new Error(`fatal: couldn't find remote ref ${BRANCH}`)) as unknown as GitCommandExecutor
    );
    await expect(local.probeRemoteBranch('/repo', BRANCH, '')).resolves.toEqual({ kind: REMOTE_BRANCH_PROBE.ABSENT });
  });

  it('fetch succeeds but origin/<branch> still does not resolve → ABSENT', async () => {
    const local = new LocalGit(probeGit(null, false) as unknown as GitCommandExecutor);
    await expect(local.probeRemoteBranch('/repo', BRANCH, '')).resolves.toEqual({ kind: REMOTE_BRANCH_PROBE.ABSENT });
  });

  it('network/auth fetch failure → FETCH_FAILED with detail, never ABSENT', async () => {
    const detail = 'ssh: connect to host gitlab.example port 22: No route to host';
    const local = new LocalGit(probeGit(new Error(detail)) as unknown as GitCommandExecutor);
    const probe = await local.probeRemoteBranch('/repo', BRANCH, '');
    expect(probe.kind).toBe(REMOTE_BRANCH_PROBE.FETCH_FAILED);
    if (probe.kind !== REMOTE_BRANCH_PROBE.FETCH_FAILED) throw new Error('expected a fetch-failed probe');
    expect(probe.detail).toContain('No route to host');
  });
});
