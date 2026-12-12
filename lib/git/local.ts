import 'server-only';

import fs from 'fs';
import os from 'os';
import path from 'path';
import { randomUUID } from 'crypto';
import { BaseRef } from './baseRef';
import { AuthedUrlResolutionError } from './errors/authedUrlResolutionError';
import { GIT_FETCH_TIMEOUT_MS } from './commandExecutor/constants/index';
import { GitCommandExecutor, gitCommandExecutor } from './commandExecutor/gitCommandExecutor';
import type { GitCommandExecutorOpts } from './commandExecutor/types/index';
import { GitCredentialHygiene } from './credentialHygiene';
import { workspacePaths } from './workspacePaths';
import { BranchNameValidator } from './branchNameValidator';

export interface DiffFile {
  file: string;
  patch: string;
  additions: number;
  deletions: number;
}

export interface LocalBranchState {
  exists: boolean;
  commitsAhead: number;
  /** commits on the base ref that the branch hasn't picked up yet (0 when current) */
  commitsBehind: number;
  /** commits on the branch that origin/<branch> does not have yet; a missing
   *  origin/<branch> counts every branch commit as unpushed */
  unpushedAhead: number;
  base: string;
  /** the branch's commit SHA — the diff fact's head anchor (Task 08) */
  headSha: string;
  stat: string;
  raw: string;
  /** origin/<branch> exists at all — not that it is current (see unpushedAhead) */
  pushed: boolean;
}

/**
 * Plain clone URL plus out-of-band git auth env for HTTPS remotes. The engine
 * supplies this (via the git-host registry) so this module stays engine-free.
 */
export type GitRemoteContext = {
  cloneUrl: string;
  env: Record<string, string>;
  redactSecrets: readonly string[];
};

export type GitRemoteContextResolver = (repoUrl: string) => Promise<GitRemoteContext>;

/** @deprecated Use {@link GitRemoteContextResolver}. */
export type AuthedUrlResolver = (repoUrl: string) => string;

/**
 * Local git operations: per-flow clones, branch diffs, pushes and worktrees.
 * Prefers the repo's registered local checkout when available, falling back
 * to a per-flow clone under workspaces/.
 */
export class LocalGit {
  constructor(private readonly gitExec: GitCommandExecutor = gitCommandExecutor) {}

  /** Run a git command (never hangs the engine: bounded timeouts). */
  private async git(
    args: string[],
    opts: {
      timeout?: number;
      maxBuffer?: number;
      env?: Record<string, string>;
      redactSecrets?: readonly string[];
    } = {}
  ): Promise<{ stdout: string; stderr: string }> {
    return this.gitExec.run(args, opts);
  }

  private async resolveRemote(repoUrl: string, resolve?: GitRemoteContextResolver): Promise<GitRemoteContext> {
    if (!resolve) {
      return { cloneUrl: repoUrl, env: {}, redactSecrets: [] };
    }
    try {
      return await resolve(repoUrl);
    } catch (e: unknown) {
      throw new AuthedUrlResolutionError(repoUrl, e);
    }
  }

  /** Clone (or reuse) a repo for a flow and fetch a branch. */
  async ensureClone(flowId: string, repoUrl: string, resolveRemote?: GitRemoteContextResolver): Promise<string> {
    const dir = this.cloneDir(flowId);
    fs.mkdirSync(path.dirname(dir), { recursive: true });
    const remote = await this.resolveRemote(repoUrl, resolveRemote);
    if (!fs.existsSync(path.join(dir, '.git'))) {
      await this.git(['clone', '--no-checkout', remote.cloneUrl, dir], {
        timeout: GIT_FETCH_TIMEOUT_MS * 8,
        env: remote.env,
        redactSecrets: remote.redactSecrets,
      });
    } else {
      await this.sanitizeOriginRemote(dir);
    }
    await this.git(['-C', dir, 'fetch', 'origin', '--prune'], {
      timeout: GIT_FETCH_TIMEOUT_MS,
      env: remote.env,
      redactSecrets: remote.redactSecrets,
    });
    return dir;
  }

  async fetchBranch(
    flowId: string,
    repoUrl: string,
    branch: string,
    resolveRemote?: GitRemoteContextResolver
  ): Promise<string> {
    await BranchNameValidator.assertValid(branch);
    const dir = await this.ensureClone(flowId, repoUrl, resolveRemote);
    const ctx = await this.resolveRemote(repoUrl, resolveRemote);
    await this.git(['-C', dir, 'fetch', 'origin', '--end-of-options', branch], {
      timeout: GIT_FETCH_TIMEOUT_MS,
      env: ctx.env,
      redactSecrets: ctx.redactSecrets,
    }).catch(() => {});
    return dir;
  }
  private async sanitizeOriginRemote(dir: string): Promise<void> {
    try {
      const { stdout } = await this.git(['-C', dir, 'remote', 'get-url', 'origin']);
      const current = stdout.trim();
      const plain = GitCredentialHygiene.stripCredentialsFromRemoteUrl(current);
      if (plain && plain !== current) {
        await this.git(['-C', dir, 'remote', 'set-url', 'origin', plain]);
      }
    } catch {
      /* no origin yet */
    }
  }

  cloneDir(flowId: string): string {
    return workspacePaths.cloneDir(flowId);
  }

  /**
   * Diff a branch against a base ref.
   * Uses the repo's registered local checkout when available (fetching first),
   * otherwise the per-flow clone under workspaces/.
   */
  async diffBranch(
    flowId: string,
    repoUrl: string,
    branch: string,
    baseRef?: string,
    localPath?: string | null,
    resolveRemote?: GitRemoteContextResolver
  ): Promise<{ files: DiffFile[]; stat: string; raw: string; headSha: string }> {
    await BranchNameValidator.assertValid(branch);
    let dir: string;
    const ctx = await this.resolveRemote(repoUrl, resolveRemote);
    if (localPath && fs.existsSync(path.join(localPath, '.git'))) {
      dir = localPath;
      await this.git(['-C', dir, 'fetch', 'origin', '--prune'], {
        timeout: GIT_FETCH_TIMEOUT_MS,
        env: ctx.env,
        redactSecrets: ctx.redactSecrets,
      }).catch(() => {});
      await this.git(['-C', dir, 'fetch', 'origin', '--end-of-options', branch], {
        timeout: GIT_FETCH_TIMEOUT_MS,
        env: ctx.env,
        redactSecrets: ctx.redactSecrets,
      }).catch(() => {});
    } else {
      dir = await this.fetchBranch(flowId, repoUrl, branch, resolveRemote);
    }
    const target = `origin/${branch}`;
    // make sure base exists; fall back to master
    let base = baseRef ?? 'origin/main';
    try {
      await this.git(['-C', dir, 'rev-parse', '--verify', base]);
    } catch {
      base = 'origin/master';
    }
    const { stdout: raw } = await this.git(['-C', dir, 'diff', `${base}...${target}`]);
    const { stdout: stat } = await this.git(['-C', dir, 'diff', '--stat', `${base}...${target}`]);
    const headSha = await this.git(['-C', dir, 'rev-parse', '--verify', target])
      .then(({ stdout }) => stdout.trim())
      .catch(() => '');
    return { files: this.parseDiff(raw), stat, raw, headSha };
  }

  /** Current branch of a local checkout (null on error / detached). */
  async currentBranch(localPath: string): Promise<string | null> {
    try {
      const { stdout } = await this.git(['-C', localPath, 'rev-parse', '--abbrev-ref', 'HEAD']);
      const b = stdout.trim();
      return b && b !== 'HEAD' ? b : null;
    } catch {
      return null;
    }
  }

  /**
   * Push a local branch to origin. Tries the configured remote first (user's git
   * credentials — local-mode philosophy), then falls back to the token-authed
   * HTTPS URL, which often works when SSH is blocked. Throws with a clear error.
   */
  async pushBranch(
    localPath: string,
    branch: string,
    repoUrl?: string,
    resolveRemote?: GitRemoteContextResolver
  ): Promise<'origin' | 'https'> {
    await BranchNameValidator.assertValid(branch);
    const base = ['-C', localPath];
    const opts = { timeout: GIT_FETCH_TIMEOUT_MS };
    try {
      await this.git([...base, 'push', '-u', 'origin', '--end-of-options', branch], opts);
      return 'origin';
    } catch (e: unknown) {
      if (!repoUrl) {
        const msg = e instanceof Error ? e.message : String(e);
        throw new Error(`git push failed: ${msg}`);
      }
    }
    const remote = await this.resolveRemote(repoUrl, resolveRemote);
    const pushOpts = {
      ...opts,
      env: remote.env,
      redactSecrets: remote.redactSecrets,
    };
    let lastErr: unknown = null;
    // retry once: local pre-push hooks (type checks) can flake, and a push that
    // got killed mid-hook may have actually landed — "Everything up-to-date" then
    // succeeds on the retry
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        await this.git([...base, 'push', remote.cloneUrl, '--end-of-options', `${branch}:${branch}`], pushOpts);
        // keep origin/<branch> in sync for later diffs
        await this.git([...base, 'fetch', 'origin', '--end-of-options', branch], pushOpts).catch(() => {});
        return 'https';
      } catch (e: unknown) {
        lastErr = e;
        console.error(e);
      }
    }
    const lastMsg = lastErr instanceof Error ? lastErr.message : lastErr != null ? String(lastErr) : 'unknown error';
    throw new Error(
      `could not push branch ${branch}. Check VPN/network access to the git host and your git credentials (${lastMsg.slice(0, 300)})`
    );
  }

  /**
   * Ground-truth state of a local branch vs its base — works even when the
   * branch was never pushed (unlike diffBranch, which needs origin/<branch>).
   * Used to recover build runs that were orphaned by a server restart.
   */
  async localBranchState(
    localPath: string,
    branch: string,
    baseBranch = 'main',
    opts: { includeDiff?: boolean } = {}
  ): Promise<LocalBranchState> {
    await BranchNameValidator.assertValid(branch);
    const none: LocalBranchState = {
      exists: false,
      commitsAhead: 0,
      commitsBehind: 0,
      unpushedAhead: 0,
      base: baseBranch,
      headSha: '',
      stat: '',
      raw: '',
      pushed: false,
    };
    const base = ['-C', localPath];
    try {
      await this.git([...base, 'rev-parse', '--verify', '--quiet', branch]);
    } catch {
      return none;
    }
    // best available base ref: fetched origin/<base> first, then local <base>/master
    let baseRef = `origin/${baseBranch}`;
    for (const cand of BaseRef.diffCandidates(baseBranch)) {
      try {
        await this.git([...base, 'rev-parse', '--verify', cand]);
        baseRef = cand;
        break;
      } catch {
        /* try next */
      }
    }
    const { stdout: count } = await this.git([...base, 'rev-list', '--count', `${baseRef}..${branch}`]);
    const commitsAhead = parseInt(count.trim(), 10) || 0;
    const { stdout: behindCount } = await this.git([...base, 'rev-list', '--count', `${branch}..${baseRef}`]);
    const commitsBehind = parseInt(behindCount.trim(), 10) || 0;
    const headSha = await this.git([...base, 'rev-parse', '--verify', branch])
      .then(({ stdout }) => stdout.trim())
      .catch(() => '');
    const raw = opts.includeDiff === false ? '' : (await this.git([...base, 'diff', `${baseRef}...${branch}`])).stdout;
    const stat =
      opts.includeDiff === false ? '' : (await this.git([...base, 'diff', '--stat', `${baseRef}...${branch}`])).stdout;
    const pushed = await this.git([...base, 'rev-parse', '--verify', '--quiet', `origin/${branch}`])
      .then(() => true)
      .catch(() => false);
    // How far the local branch is ahead of origin/<branch> — the push-state
    // signal ("local_only") for callers. `pushed` only says origin/<branch>
    // exists, so a stale (or missing) remote ref needs this count.
    const unpushedAhead = pushed
      ? await this.git([...base, 'rev-list', '--count', `origin/${branch}..${branch}`]).then(
          ({ stdout }) => parseInt(stdout.trim(), 10) || 0
        )
      : commitsAhead;
    return { exists: true, commitsAhead, commitsBehind, unpushedAhead, base: baseRef, headSha, stat, raw, pushed };
  }

  // ── remote-branch probes (resolve §6A attribution — F-R11/F-R12) ────────

  /**
   * Bounded remote-context opts for the probes: the git-auth env + redaction
   * when a repoUrl resolves, plain local-remote-config opts otherwise (an
   * empty repoUrl still probes — the fetch fails and the caller skips).
   */
  private async probeOpts(repoUrl: string, resolveRemote?: GitRemoteContextResolver): Promise<GitCommandExecutorOpts> {
    const opts: GitCommandExecutorOpts = { timeout: GIT_FETCH_TIMEOUT_MS };
    if (!repoUrl) return opts;
    const remote = await this.resolveRemote(repoUrl, resolveRemote).catch(() => null);
    if (remote) {
      opts.env = remote.env;
      opts.redactSecrets = remote.redactSecrets;
    }
    return opts;
  }

  /**
   * Fetch-probe: does `origin/<branch>` still exist on the remote (F-R12)?
   * Fetches the branch (bounded, env/redaction — a failed fetch answers
   * false), then verifies the fetched ref locally. Read-only: a missing
   * remote branch answers false instead of being re-created by a push.
   */
  async remoteBranchExists(
    localPath: string,
    branch: string,
    repoUrl: string,
    resolveRemote?: GitRemoteContextResolver
  ): Promise<boolean> {
    await BranchNameValidator.assertValid(branch);
    const opts = await this.probeOpts(repoUrl, resolveRemote);
    const fetched = await this.git(['-C', localPath, 'fetch', 'origin', '--end-of-options', branch], opts)
      .then(() => true)
      .catch(() => false);
    if (!fetched) return false;
    return await this.git(['-C', localPath, 'rev-parse', '--verify', '--quiet', `origin/${branch}`])
      .then(() => true)
      .catch(() => false);
  }

  /**
   * Containment read (F-R11): is the local branch's head an ancestor of the
   * FETCHED `origin/<branch>`? The fetch first (bounded, env/redaction,
   * failure tolerated), then `merge-base --is-ancestor` — false when either
   * step fails (the caller treats a false like "not contained").
   */
  async localHeadInRemoteBranch(
    localPath: string,
    branch: string,
    repoUrl: string,
    resolveRemote?: GitRemoteContextResolver
  ): Promise<boolean> {
    await BranchNameValidator.assertValid(branch);
    const opts = await this.probeOpts(repoUrl, resolveRemote);
    await this.git(['-C', localPath, 'fetch', 'origin', '--end-of-options', branch], opts).catch(() => undefined);
    return await this.git(['-C', localPath, 'merge-base', '--is-ancestor', branch, `origin/${branch}`])
      .then(() => true)
      .catch(() => false);
  }

  // ── diff-attribution reads (Task 08) ─────────────────────────────────────

  /**
   * Resolve a ref (branch, tag or SHA) to the commit it points at — the local
   * ref first, then `origin/<ref>`. Null when neither resolves: the caller
   * decides the fallback (an unanchored capture stays unattributed).
   */
  async resolveSha(dir: string, ref: string): Promise<string | null> {
    BranchNameValidator.rejectInvalidShape(ref);
    for (const candidate of [ref, `origin/${ref}`]) {
      try {
        const { stdout } = await this.git(['-C', dir, 'rev-parse', '--verify', `${candidate}^{commit}`]);
        const sha = stdout.trim();
        if (sha) return sha;
      } catch {
        /* try the next form */
      }
    }
    return null;
  }

  /** The committed diff between two SHAs (the two-dot range `from..to`). */
  async diffShaRange(dir: string, fromSha: string, toSha: string): Promise<{ stat: string; raw: string }> {
    BranchNameValidator.rejectInvalidShape(fromSha);
    BranchNameValidator.rejectInvalidShape(toSha);
    const { stdout: raw } = await this.git(['-C', dir, 'diff', fromSha, toSha]);
    const { stdout: stat } = await this.git(['-C', dir, 'diff', '--stat', fromSha, toSha]);
    return { stat, raw };
  }

  /**
   * The working tree's uncommitted diff against a ref/SHA — tracked
   * modifications AND untracked files. Staged through a throwaway index
   * (`GIT_INDEX_FILE`), so the worktree's own index is never touched — the
   * capture stays read-only to the worktree's git state.
   */
  async worktreeDiff(dir: string, baseRef: string): Promise<{ stat: string; raw: string }> {
    BranchNameValidator.rejectInvalidShape(baseRef);
    const tmpIndex = path.join(os.tmpdir(), `devflow-wtindex-${randomUUID()}`);
    const env = { GIT_INDEX_FILE: tmpIndex };
    try {
      await this.git(['-C', dir, 'read-tree', 'HEAD'], { env });
      await this.git(['-C', dir, 'add', '-A', '--'], { env });
      const { stdout: raw } = await this.git(['-C', dir, 'diff', '--cached', baseRef], { env });
      const { stdout: stat } = await this.git(['-C', dir, 'diff', '--cached', '--stat', baseRef], { env });
      return { stat, raw };
    } finally {
      fs.rmSync(tmpIndex, { force: true });
    }
  }

  // ── worktrees ────────────────────────────────────────────────────────────
  // Moved to lib/git/worktrees.ts (Phase 1): the pure worktree layer
  // (create/list/preflight/remove + porcelain parsing), consumed via the
  // engine adapter in lib/engine/worktree-lifecycle.ts.

  private parseDiff(raw: string): DiffFile[] {
    const files: DiffFile[] = [];
    const chunks = raw.split(/^diff --git /m).filter(Boolean);
    for (const c of chunks) {
      const head = c.split('\n', 1)[0];
      const m = head.match(/a\/(.+?) b\/(.+)/);
      const file = m ? m[2] : head;
      let additions = 0;
      let deletions = 0;
      for (const line of c.split('\n')) {
        if (line.startsWith('+') && !line.startsWith('+++')) additions++;
        else if (line.startsWith('-') && !line.startsWith('---')) deletions++;
      }
      files.push({ file, patch: 'diff --git ' + c, additions, deletions });
    }
    return files;
  }
}

/** Shared local-git reads (stateless — decision Q9, plain module const). */
export const localGit = new LocalGit();

/** The per-flow workspace clone directory (`workspaces/clones/<flowId>`), or null when absent. */
export function workspaceForFlow(flowId: string): string | null {
  const dir = workspacePaths.cloneDir(flowId);
  try {
    const dotGit = path.join(dir, '.git');
    if (!fs.existsSync(dotGit)) return null;
    return fs.lstatSync(dotGit).isDirectory() ? dir : null;
  } catch {
    return null;
  }
}
