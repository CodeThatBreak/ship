import { describe, expect, it, vi } from 'vitest';
import { Worktrees } from './worktrees';
import { parseWorktreeList, worktreeBranchName } from './utils/parseWorktreeList';
import { sanitizeWorktreeName } from './utils/sanitizeWorktreeName';
import type { GitCommandExecutor } from '../commandExecutor/gitCommandExecutor';
import { GitCommandError } from '../commandExecutor/errors/gitCommandError';
import { loggerSpies, resetLoggerSpies } from '@/tests/helpers/loggerMock';

vi.mock('@/lib/logging/logger', async () => {
  const { makeLoggerMock } = await import('@/tests/helpers/loggerMock');
  return { logger: makeLoggerMock(), moduleLogger: () => makeLoggerMock() };
});

type GitArgs = readonly string[];

/** Bind the private switchWorktreeBranch (existing Task-20 test convention). */
function switchWorktreeBranchOf(
  wt: Worktrees
): (dir: string, branch: string, base?: string) => Promise<{ headBranch: string; switched: boolean; reason?: string }> {
  return (
    wt as unknown as {
      switchWorktreeBranch: (
        dir: string,
        branch: string,
        base?: string
      ) => Promise<{ headBranch: string; switched: boolean; reason?: string }>;
    }
  ).switchWorktreeBranch.bind(wt);
}

/**
 * Fake GitCommandExecutor dispatching on subcommand/ref patterns (the local.test.ts
 * `fakeGit`/`failingFakeGit` convention): a pattern in `failPatterns` throws
 * (non-zero exit); otherwise the first handler pattern found in the args wins;
 * unhandled args throw exit 128.
 */
function fakeGit(
  handlers: Record<string, (args: GitArgs) => string>,
  failPatterns: readonly string[] = []
): { run: ReturnType<typeof vi.fn> } {
  const run = vi.fn(async (args: GitArgs): Promise<{ stdout: string; stderr: string }> => {
    if (failPatterns.some(p => args.includes(p))) {
      throw new Error(`git exited 128: ${args.join(' ')}`);
    }
    for (const [pattern, handler] of Object.entries(handlers)) {
      if (args.includes(pattern)) {
        return { stdout: handler(args), stderr: '' };
      }
    }
    throw new Error(`git exited 128: ${args.join(' ')}`);
  });
  return { run };
}

/** Bind the private setPushAutoSetupRemote (existing Task-20 test convention). */
function setPushAutoSetupRemoteOf(wt: Worktrees): (repoPath: string) => Promise<void> {
  return (
    wt as unknown as {
      setPushAutoSetupRemote: (repoPath: string) => Promise<void>;
    }
  ).setPushAutoSetupRemote.bind(wt);
}

describe('worktrees helpers', () => {
  it('parses NUL-delimited porcelain output', () => {
    const raw = [
      'worktree /repo',
      'HEAD abc123',
      'branch refs/heads/main',
      '',
      'worktree /wt/one',
      'HEAD def456',
      'branch refs/heads/bugfix/x',
      '',
    ].join('\0');
    const parsed = parseWorktreeList(raw, { nulDelimited: true });
    expect(parsed).toHaveLength(2);
    expect(parsed[0]?.isMainWorktree).toBe(true);
    const branchWt = parsed[1];
    if (!branchWt) throw new Error('expected branch worktree entry');
    expect(worktreeBranchName(branchWt)).toBe('bugfix/x');
  });

  it('sanitizes worktree directory names', () => {
    expect(sanitizeWorktreeName('  Fix  Login Bug! ')).toBe('fix-login-bug');
    expect(sanitizeWorktreeName('x'.repeat(60)).length).toBe(48);
  });

  it('returns empty lists for empty porcelain', () => {
    expect(parseWorktreeList('')).toEqual([]);
  });
});

describe('Worktrees dirty probe', () => {
  it('collapses untracked directories instead of enumerating every file', async () => {
    const run = vi.fn(async () => ({ stdout: '', stderr: '' }));
    const wt = new Worktrees({ run } as unknown as GitCommandExecutor);

    await expect(wt.isWorktreeDirty('/wt')).resolves.toBe(false);
    expect(run).toHaveBeenCalledWith(expect.arrayContaining(['--untracked-files=normal']), expect.any(Object));
  });
});

describe('Worktrees branch reuse (Task 20)', () => {
  it('refuses to switch a dirty reused worktree (CR-107)', async () => {
    const wt = new Worktrees();
    const switchBranch = (
      wt as unknown as {
        switchWorktreeBranch: (
          dir: string,
          branch: string,
          base?: string
        ) => Promise<{ headBranch: string; switched: boolean; reason?: string }>;
      }
    ).switchWorktreeBranch.bind(wt);

    const isDirty = vi.spyOn(wt, 'isWorktreeDirty').mockResolvedValue(true);
    vi.spyOn(wt, 'headBranch').mockResolvedValue('feature/current');

    const result = await switchBranch('/tmp/wt', 'feature/other');
    expect(result.switched).toBe(false);
    expect(result.reason).toMatch(/uncommitted/i);
    expect(result.headBranch).toBe('feature/current');
    expect(isDirty).toHaveBeenCalledWith('/tmp/wt');
  });
});

describe('Worktrees origin-only fallback (resolve D-R1/D-R2)', () => {
  const REPO = '/repo';
  const BRANCH = 'feature/external';
  const DIR = '/repo/.worktrees/feature-external';
  const HEADS_REF = `refs/heads/${BRANCH}`;
  const REMOTE_REF = `refs/remotes/origin/${BRANCH}`;

  /** porcelain listing holding only the main worktree (the target dir is new) */
  const porcelainMainOnly = ['worktree /repo', 'HEAD abc123', 'branch refs/heads/main', ''].join('\0');

  /**
   * Handlers shared by the create tests: main-only listing, a clean worktree,
   * and the verifyCreated probe (HEAD oid + abbrev-ref + shared common dir).
   * Key order matters: `--abbrev-ref` is matched before `HEAD`.
   */
  const createShared = {
    list: () => porcelainMainOnly,
    status: () => '',
    '--abbrev-ref': () => BRANCH,
    ['HEAD']: () => 'abc123',
    '--git-common-dir': () => '/repo/.git',
    // already set anywhere → setPushAutoSetupRemote returns without a local write
    'push.autoSetupRemote': () => 'true',
  };

  const addCall = (git: { run: ReturnType<typeof vi.fn> }): string[] | undefined =>
    git.run.mock.calls.find(([args]) => args.includes('add'))?.[0];

  it('adopts an origin-only branch: worktree add -b off origin/<branch> (D-R1)', async () => {
    const git = fakeGit(
      {
        ...createShared,
        fetch: () => '',
        [REMOTE_REF]: () => 'abc123',
        add: () => '',
      },
      [HEADS_REF] // local branch missing — the origin-only case
    );
    const wt = new Worktrees(git as unknown as GitCommandExecutor);

    const result = await wt.createWorktree({ repoPath: REPO, dir: DIR, branch: BRANCH, base: 'main' });

    // the checkout targets the remote branch's commits, never a fresh branch off
    // base — and never `--track`, which a narrow clone refuses outright
    expect(addCall(git)).toEqual(['-C', REPO, 'worktree', 'add', '-b', BRANCH, DIR, `origin/${BRANCH}`]);
    expect(addCall(git)).not.toContain('--no-track');
    expect(addCall(git)).not.toContain('--track');

    // the bounded fetch ran against the hub before the probe, with the explicit
    // refspec a narrow clone needs to materialize origin/<branch>
    const fetchCall = git.run.mock.calls.find(([args]) => args.includes('fetch'));
    expect(fetchCall?.[0]).toEqual([
      '-C',
      REPO,
      'fetch',
      'origin',
      '--end-of-options',
      `+refs/heads/${BRANCH}:refs/remotes/origin/${BRANCH}`,
    ]);

    expect(result).toEqual({
      dir: DIR,
      branch: BRANCH,
      headBranch: BRANCH,
      base: `origin/${BRANCH}`,
      reused: false,
    });

    // no fabricated lineage on an adopted branch — the provenance write is
    // create-new-path only
    expect(git.run.mock.calls.some(([args]) => args.includes(`branch.${BRANCH}.base`))).toBe(false);
  });

  it('fetch failure degrades to the create-new path off base, unchanged (D-R1)', async () => {
    const git = fakeGit(
      {
        ...createShared,
        add: () => '',
        [`branch.${BRANCH}.base`]: () => '',
        'origin/main': () => 'def456',
      },
      ['fetch', HEADS_REF, REMOTE_REF]
    );
    const wt = new Worktrees(git as unknown as GitCommandExecutor);

    const result = await wt.createWorktree({ repoPath: REPO, dir: DIR, branch: BRANCH, base: 'main' });

    expect(addCall(git)).toEqual(['-C', REPO, 'worktree', 'add', '--no-track', '-b', BRANCH, DIR, 'origin/main']);
    expect(result.base).toBe('origin/main');
    // the existing provenance write still fires on the create-new path
    expect(git.run.mock.calls.some(([args]) => args.includes(`branch.${BRANCH}.base`))).toBe(true);
  });

  it('genuinely new branch (fetch ran, no remote ref): create-new path unchanged (D-R1)', async () => {
    const git = fakeGit(
      {
        ...createShared,
        fetch: () => '',
        add: () => '',
        [`branch.${BRANCH}.base`]: () => '',
        'origin/main': () => 'def456',
      },
      [HEADS_REF, REMOTE_REF]
    );
    const wt = new Worktrees(git as unknown as GitCommandExecutor);

    const result = await wt.createWorktree({ repoPath: REPO, dir: DIR, branch: BRANCH, base: 'main' });

    expect(addCall(git)).toEqual(['-C', REPO, 'worktree', 'add', '--no-track', '-b', BRANCH, DIR, 'origin/main']);
    expect(result.base).toBe('origin/main');
    expect(git.run.mock.calls.some(([args]) => args.includes(`branch.${BRANCH}.base`))).toBe(true);
  });

  it('existing local branch: plain checkout, no fetch issued (D-R1 unchanged)', async () => {
    const git = fakeGit({
      ...createShared,
      [HEADS_REF]: () => 'abc123',
      add: () => '',
    });
    const wt = new Worktrees(git as unknown as GitCommandExecutor);

    const result = await wt.createWorktree({ repoPath: REPO, dir: DIR, branch: BRANCH, base: 'main' });

    expect(addCall(git)).toEqual(['-C', REPO, 'worktree', 'add', DIR, '--end-of-options', BRANCH]);
    expect(result.base).toBeNull();
    expect(git.run.mock.calls.some(([args]) => args.includes('fetch'))).toBe(false);
  });

  it('adopts an origin-only branch: switch -c off origin/<branch> (D-R2)', async () => {
    const git = fakeGit(
      {
        status: () => '', // clean reused worktree
        fetch: () => '',
        switch: () => '',
        '--abbrev-ref': () => 'main', // currently on main
        [REMOTE_REF]: () => 'abc123',
      },
      [HEADS_REF]
    );
    const wt = new Worktrees(git as unknown as GitCommandExecutor);
    const switchBranch = switchWorktreeBranchOf(wt);

    const result = await switchBranch(DIR, BRANCH, 'main');

    expect(result).toEqual({ headBranch: BRANCH, switched: true });
    const switchCall = git.run.mock.calls.find(([args]) => args.includes('switch'));
    expect(switchCall?.[0]).toEqual([
      '-C',
      DIR,
      'switch',
      '-c',
      BRANCH,
      '--end-of-options',
      `origin/${BRANCH}`,
    ]);
  });

  it('the branch fetch names an explicit refspec so a narrow clone still materializes origin/<branch>', async () => {
    const git = fakeGit(
      {
        status: () => '',
        fetch: () => '',
        switch: () => '',
        '--abbrev-ref': () => 'main',
        [REMOTE_REF]: () => 'abc123',
      },
      [HEADS_REF]
    );
    const wt = new Worktrees(git as unknown as GitCommandExecutor);
    const switchBranch = switchWorktreeBranchOf(wt);

    await switchBranch(DIR, BRANCH, 'main');

    const fetchCall = git.run.mock.calls.find(([args]) => args.includes('fetch'));
    expect(fetchCall?.[0]).toEqual([
      '-C',
      DIR,
      'fetch',
      'origin',
      '--end-of-options',
      `+refs/heads/${BRANCH}:refs/remotes/origin/${BRANCH}`,
    ]);
  });

  it('switch with no remote ref: create-new switch path unchanged (D-R2 fetch failure)', async () => {
    const git = fakeGit(
      {
        status: () => '',
        switch: () => '',
        '--abbrev-ref': () => 'main',
        'origin/main': () => 'def456',
      },
      ['fetch', HEADS_REF, REMOTE_REF]
    );
    const wt = new Worktrees(git as unknown as GitCommandExecutor);
    const switchBranch = switchWorktreeBranchOf(wt);

    const result = await switchBranch(DIR, BRANCH, 'main');

    expect(result).toEqual({ headBranch: BRANCH, switched: true });
    const switchCall = git.run.mock.calls.find(([args]) => args.includes('switch'));
    expect(switchCall?.[0]).toEqual(['-C', DIR, 'switch', '-c', BRANCH, '--end-of-options', 'origin/main']);
  });
});

describe('Worktrees ensureBranchExists — a plain checkout with no worktree (worktrees disabled)', () => {
  const REPO = '/repo';
  const BRANCH = 'bugfix/space-1-abc123';
  const HEADS_REF = `refs/heads/${BRANCH}`;
  const REMOTE_REF = `refs/remotes/origin/${BRANCH}`;

  const branchCreateCall = (git: { run: ReturnType<typeof vi.fn> }): string[] | undefined =>
    git.run.mock.calls.find(([args]) => args.includes('branch'))?.[0];

  it('an existing local branch is left alone — no fetch, no create', async () => {
    const git = fakeGit({ [HEADS_REF]: () => 'abc123' });
    const wt = new Worktrees(git as unknown as GitCommandExecutor);

    await wt.ensureBranchExists(REPO, BRANCH, 'main');

    expect(git.run.mock.calls.some(([args]) => args.includes('fetch'))).toBe(false);
    expect(branchCreateCall(git)).toBeUndefined();
  });

  it('an origin-only branch is fetched with the explicit refspec and not re-created', async () => {
    const git = fakeGit(
      { fetch: () => '', [REMOTE_REF]: () => 'abc123' },
      [HEADS_REF] // no local branch — the origin-only case
    );
    const wt = new Worktrees(git as unknown as GitCommandExecutor);

    await wt.ensureBranchExists(REPO, BRANCH, 'main');

    const fetchCall = git.run.mock.calls.find(([args]) => args.includes('fetch'));
    expect(fetchCall?.[0]).toEqual([
      '-C',
      REPO,
      'fetch',
      'origin',
      '--end-of-options',
      `+refs/heads/${BRANCH}:refs/remotes/origin/${BRANCH}`,
    ]);
    expect(branchCreateCall(git)).toBeUndefined();
  });

  it('a genuinely new branch is created off the resolved base, untracked', async () => {
    const git = fakeGit(
      {
        fetch: () => '',
        branch: () => '',
        [`branch.${BRANCH}.base`]: () => '',
        'origin/main': () => 'def456',
      },
      [HEADS_REF, REMOTE_REF]
    );
    const wt = new Worktrees(git as unknown as GitCommandExecutor);

    await wt.ensureBranchExists(REPO, BRANCH, 'main');

    expect(branchCreateCall(git)).toEqual([
      '-C',
      REPO,
      'branch',
      '--no-track',
      '--end-of-options',
      BRANCH,
      'origin/main',
    ]);
    // provenance rides the same create-new rule the worktree path uses
    expect(git.run.mock.calls.some(([args]) => args.includes(`branch.${BRANCH}.base`))).toBe(true);
  });
});

describe('Worktrees setPushAutoSetupRemote (T29)', () => {
  const REPO = '/repo';
  const CONFIG_KEY = 'push.autoSetupRemote';

  /** Fake executor whose `--get` throws a GitCommandError carrying `getCode`. */
  function gitWithGetCode(getCode: number): { run: ReturnType<typeof vi.fn> } {
    const run = vi.fn(async (args: GitArgs): Promise<{ stdout: string; stderr: string }> => {
      if (args.includes('--get') && args.includes(CONFIG_KEY)) {
        throw GitCommandError.fromExecError(
          args,
          Object.assign(new Error('Command failed'), { code: getCode, killed: false, signal: null, stderr: '' })
        );
      }
      return { stdout: '', stderr: '' };
    });
    return { run };
  }

  const localWriteCallOf = (git: { run: ReturnType<typeof vi.fn> }): GitArgs | undefined =>
    git.run.mock.calls.find(([args]) => args.includes('--local') && args.includes(CONFIG_KEY))?.[0];

  it('unset (exit 1) → sets push.autoSetupRemote=true locally', async () => {
    const git = gitWithGetCode(1);
    const wt = new Worktrees(git as unknown as GitCommandExecutor);

    await setPushAutoSetupRemoteOf(wt)(REPO);

    expect(localWriteCallOf(git)).toEqual(['-C', REPO, 'config', '--local', CONFIG_KEY, 'true']);
  });

  it('read failure (exit 128) → does not write', async () => {
    resetLoggerSpies();
    const git = gitWithGetCode(128);
    const wt = new Worktrees(git as unknown as GitCommandExecutor);

    await setPushAutoSetupRemoteOf(wt)(REPO);

    expect(localWriteCallOf(git)).toBeUndefined();
    expect(loggerSpies.warn).toHaveBeenCalledWith(expect.anything(), 'failed to set push.autoSetupRemote');
  });
});
