import 'server-only';

import fs from 'fs';
import os from 'os';
import path from 'path';
import { randomUUID } from 'crypto';
import { BaseRef } from '../baseRef';
import { AuthedUrlResolutionError } from '../errors/authedUrlResolutionError';
import { BaseRefNotFoundError } from '../errors/baseRefNotFoundError';
import { PushBranchError } from '../errors/pushBranchError';
import { GIT_FETCH_TIMEOUT_MS } from '../commandExecutor/constants/index';
import { GitCommandExecutor, gitCommandExecutor } from '../commandExecutor/gitCommandExecutor';
import type { GitCommandExecutorOpts, GitCommandResult } from '../commandExecutor/types/index';
import { GitCredentialHygiene } from '../credentialHygiene';
import { workspacePaths } from '../workspacePaths';
import { BranchNameValidator } from '../branchNameValidator';
import { refspecFor } from '../remoteRefspec';
import {
  DEFAULT_BASE_BRANCH,
  DEFAULT_BASE_REF,
  FALLBACK_BASE_REF,
  GIT_CLONE_TIMEOUT_MS,
  PUSH_ATTEMPT_LIMIT,
  PUSH_ERROR_DETAIL_MAX_LENGTH,
  REMOTE_BRANCH_ABSENT_PATTERNS,
} from './constants/index';
import type {
  DiffBranchResult,
  GitRemoteContext,
  GitRemoteContextResolver,
  LocalBranchState,
  LocalBranchStateOptions,
  RemoteBranchProbe,
  ShaRangeDiff,
} from './types/index';
import { REMOTE_BRANCH_PROBE } from './types/index';
import { parseDiff } from './utils/parseDiff';
import { pathExists } from './utils/pathExists';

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
    opts: GitCommandExecutorOpts = {}
  ): Promise<GitCommandResult> {
    return this.gitExec.run(args, opts);
  }

  /** Executor opts carrying a resolved remote's out-of-band auth env + redaction. */
  private remoteOpts(ctx: GitRemoteContext, timeout: number = GIT_FETCH_TIMEOUT_MS): GitCommandExecutorOpts {
    return { timeout, env: ctx.env, redactSecrets: ctx.redactSecrets };
  }

  /** Whether `git rev-parse --verify <ref>` succeeds under the given arg prefix (e.g. `['-C', dir]`). */
  private async refResolves(prefixArgs: readonly string[], ref: string): Promise<boolean> {
    try {
      await this.git([...prefixArgs, 'rev-parse', '--verify', '--quiet', ref]);
      return true;
    } catch {
      return false;
    }
  }

  /** Trimmed `rev-parse --verify <ref>` output, or '' when the ref does not resolve. */
  private async headShaOrEmpty(prefixArgs: readonly string[], ref: string): Promise<string> {
    return this.git([...prefixArgs, 'rev-parse', '--verify', ref])
      .then(({ stdout }) => stdout.trim())
      .catch(() => '');
  }

  /** `git rev-list --count <range>` as a number (unparseable output counts as 0). */
  private async revListCount(prefixArgs: readonly string[], range: string): Promise<number> {
    const { stdout } = await this.git([...prefixArgs, 'rev-list', '--count', range]);
    return parseInt(stdout.trim(), 10) || 0;
  }

  /** `git fetch origin --prune` — throws on failure; callers choose to swallow. */
  private async fetchPrune(dir: string, opts: GitCommandExecutorOpts): Promise<void> {
    await this.git(['-C', dir, 'fetch', 'origin', '--prune'], opts);
  }

  /**
   * `git fetch origin <branch>` — throws on failure; callers choose to swallow.
   *
   * The refspec is explicit rather than a bare branch name. Every caller goes
   * on to read `origin/<branch>`, and a bare name only writes FETCH_HEAD when
   * the clone is narrow (`--single-branch`, or a repo whose fetch refspec was
   * narrowed): the ref would look absent on a branch that is demonstrably
   * still on the remote, so a push probe would report "branch gone" and skip
   * the push. Naming the mapping makes the fetched ref real in both shapes.
   */
  private async fetchBranchRef(dir: string, branch: string, opts: GitCommandExecutorOpts): Promise<void> {
    await this.git(['-C', dir, 'fetch', 'origin', '--end-of-options', refspecFor(branch)], opts);
  }

  /**
   * One `git diff` range as a stat+raw pair. The two reads are independent,
   * so they run concurrently; the stat read inserts `--stat` after `diff`.
   */
  private async diffStatRaw(
    prefixArgs: readonly string[],
    diffArgs: readonly string[],
    opts: GitCommandExecutorOpts = {}
  ): Promise<ShaRangeDiff> {
    const [rawResult, statResult] = await Promise.all([
      this.git([...prefixArgs, 'diff', ...diffArgs], opts),
      this.git([...prefixArgs, 'diff', '--stat', ...diffArgs], opts),
    ]);
    return { stat: statResult.stdout, raw: rawResult.stdout };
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
    const remote = await this.resolveRemote(repoUrl, resolveRemote);
    return this.ensureCloneWithRemote(flowId, remote);
  }

  /** {@link ensureClone} with the remote already resolved (no second resolution). */
  private async ensureCloneWithRemote(flowId: string, remote: GitRemoteContext): Promise<string> {
    const dir = workspacePaths.cloneDir(flowId);
    await fs.promises.mkdir(path.dirname(dir), { recursive: true });
    if (!(await pathExists(path.join(dir, '.git')))) {
      await this.git(['clone', '--no-checkout', remote.cloneUrl, dir], this.remoteOpts(remote, GIT_CLONE_TIMEOUT_MS));
    } else {
      await this.sanitizeOriginRemote(dir);
    }
    await this.fetchPrune(dir, this.remoteOpts(remote));
    return dir;
  }

  async fetchBranch(
    flowId: string,
    repoUrl: string,
    branch: string,
    resolveRemote?: GitRemoteContextResolver
  ): Promise<string> {
    await BranchNameValidator.assertValid(branch);
    const remote = await this.resolveRemote(repoUrl, resolveRemote);
    return this.fetchBranchWithRemote(flowId, branch, remote);
  }

  /** {@link fetchBranch} with branch already validated and remote already resolved. */
  private async fetchBranchWithRemote(flowId: string, branch: string, remote: GitRemoteContext): Promise<string> {
    const dir = await this.ensureCloneWithRemote(flowId, remote);
    await this.fetchBranchRef(dir, branch, this.remoteOpts(remote)).catch(() => {});
    return dir;
  }

  private async sanitizeOriginRemote(dir: string): Promise<void> {
    let current: string;
    try {
      const { stdout } = await this.git(['-C', dir, 'remote', 'get-url', 'origin']);
      current = stdout.trim();
    } catch {
      return; // no origin yet
    }
    const plain = GitCredentialHygiene.stripCredentialsFromRemoteUrl(current);
    if (plain && plain !== current) {
      await this.git(['-C', dir, 'remote', 'set-url', 'origin', plain]);
    }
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
  ): Promise<DiffBranchResult> {
    await BranchNameValidator.assertValid(branch);
    let dir: string;
    const ctx = await this.resolveRemote(repoUrl, resolveRemote);
    const opts = this.remoteOpts(ctx);
    if (localPath && (await pathExists(path.join(localPath, '.git')))) {
      dir = localPath;
      await this.fetchPrune(dir, opts).catch(() => {});
      await this.fetchBranchRef(dir, branch, opts).catch(() => {});
    } else {
      dir = await this.fetchBranchWithRemote(flowId, branch, ctx);
    }
    const target = `origin/${branch}`;
    // An explicitly named base must resolve — never silently substitute another
    // ref for the one the caller asked to diff against. With no base named,
    // fall back from the default fetched ref to master, and fail typed when
    // neither resolves instead of surfacing a raw diff error.
    let base: string;
    if (baseRef) {
      if (!(await this.refResolves(['-C', dir], baseRef))) {
        throw new BaseRefNotFoundError(baseRef, [baseRef]);
      }
      base = baseRef;
    } else if (await this.refResolves(['-C', dir], DEFAULT_BASE_REF)) {
      base = DEFAULT_BASE_REF;
    } else if (await this.refResolves(['-C', dir], FALLBACK_BASE_REF)) {
      base = FALLBACK_BASE_REF;
    } else {
      throw new BaseRefNotFoundError(DEFAULT_BASE_BRANCH, [DEFAULT_BASE_REF, FALLBACK_BASE_REF]);
    }
    const [{ stat, raw }, headSha] = await Promise.all([
      this.diffStatRaw(['-C', dir], [`${base}...${target}`]),
      this.headShaOrEmpty(['-C', dir], target),
    ]);
    return { files: parseDiff(raw), stat, raw, headSha };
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
        const detail = e instanceof Error ? e.message : String(e);
        throw new PushBranchError(branch, detail, false);
      }
    }
    const remote = await this.resolveRemote(repoUrl, resolveRemote);
    const pushOpts = this.remoteOpts(remote);
    let lastErr: unknown = null;
    // retry once: local pre-push hooks (type checks) can flake, and a push that
    // got killed mid-hook may have actually landed — "Everything up-to-date" then
    // succeeds on the retry
    for (let attempt = 0; attempt < PUSH_ATTEMPT_LIMIT; attempt++) {
      try {
        await this.git([...base, 'push', remote.cloneUrl, '--end-of-options', `${branch}:${branch}`], pushOpts);
        // keep origin/<branch> in sync for later diffs — explicit refspec so a
        // narrow clone records the new remote ref instead of only FETCH_HEAD
        await this.git([...base, 'fetch', 'origin', '--end-of-options', refspecFor(branch)], pushOpts).catch(
          () => {}
        );
        return 'https';
      } catch (e: unknown) {
        lastErr = e;
      }
    }
    const lastDetail =
      lastErr instanceof Error ? lastErr.message : lastErr != null ? String(lastErr) : 'unknown error';
    throw new PushBranchError(branch, lastDetail.slice(0, PUSH_ERROR_DETAIL_MAX_LENGTH), true);
  }

  /**
   * Ground-truth state of a local branch vs its base — works even when the
   * branch was never pushed (unlike diffBranch, which needs origin/<branch>).
   * Used to recover build runs that were orphaned by a server restart.
   */
  async localBranchState(
    localPath: string,
    branch: string,
    baseBranch = DEFAULT_BASE_BRANCH,
    opts: LocalBranchStateOptions = {}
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
    if (!(await this.refResolves(base, branch))) {
      return none;
    }
    // best available base ref: fetched origin/<base> first, then local <base>/master
    const candidates = BaseRef.diffCandidates(baseBranch);
    let baseRef: string | undefined;
    for (const cand of candidates) {
      if (await this.refResolves(base, cand)) {
        baseRef = cand;
        break;
      }
    }
    if (!baseRef) {
      throw new BaseRefNotFoundError(baseBranch, candidates);
    }
    const commitsAhead = await this.revListCount(base, `${baseRef}..${branch}`);
    const commitsBehind = await this.revListCount(base, `${branch}..${baseRef}`);
    const headSha = await this.headShaOrEmpty(base, branch);
    const { stat, raw } =
      opts.includeDiff === false
        ? { stat: '', raw: '' }
        : await this.diffStatRaw(base, [`${baseRef}...${branch}`]);
    const pushed = await this.refResolves(base, `origin/${branch}`);
    // How far the local branch is ahead of origin/<branch> — the push-state
    // signal ("local_only") for callers. `pushed` only says origin/<branch>
    // exists, so a stale (or missing) remote ref needs this count.
    const unpushedAhead = pushed ? await this.revListCount(base, `origin/${branch}..${branch}`) : commitsAhead;
    return { exists: true, commitsAhead, commitsBehind, unpushedAhead, base: baseRef, headSha, stat, raw, pushed };
  }

  /**
   * Bounded remote-context opts for the probes: the git-auth env + redaction
   * when a repoUrl resolves, plain local-remote-config opts otherwise (an
   * empty repoUrl still probes — the fetch fails and the caller skips).
   */
  private async probeOpts(repoUrl: string, resolveRemote?: GitRemoteContextResolver): Promise<GitCommandExecutorOpts> {
    if (!repoUrl) return { timeout: GIT_FETCH_TIMEOUT_MS };
    const remote = await this.resolveRemote(repoUrl, resolveRemote).catch(() => null);
    return remote ? this.remoteOpts(remote) : { timeout: GIT_FETCH_TIMEOUT_MS };
  }

  /**
   * Fetch-probe: does `origin/<branch>` still exist on the remote? (T18)
   * Fetches the branch (bounded, env/redaction), then verifies the fetched
   * ref locally. The typed result separates the three outcomes the old
   * boolean conflated: a FAILED fetch (network/auth/timeout) is
   * `fetch-failed` with the error detail — only a fetch that proves the ref
   * absent (git's couldn't-find-remote-ref signature, or a successful fetch
   * after which the ref still does not resolve) answers `absent`. Read-only:
   * an absent branch is never re-created by a push; a fetch-failed probe
   * proves nothing and callers retry next cycle.
   */
  async probeRemoteBranch(
    localPath: string,
    branch: string,
    repoUrl: string,
    resolveRemote?: GitRemoteContextResolver
  ): Promise<RemoteBranchProbe> {
    await BranchNameValidator.assertValid(branch);
    const opts = await this.probeOpts(repoUrl, resolveRemote);
    try {
      await this.fetchBranchRef(localPath, branch, opts);
    } catch (e: unknown) {
      const detail = e instanceof Error ? e.message : String(e);
      if (REMOTE_BRANCH_ABSENT_PATTERNS.some(pattern => pattern.test(detail))) {
        return { kind: REMOTE_BRANCH_PROBE.ABSENT };
      }
      return { kind: REMOTE_BRANCH_PROBE.FETCH_FAILED, detail };
    }
    const resolves = await this.refResolves(['-C', localPath], `origin/${branch}`);
    return resolves ? { kind: REMOTE_BRANCH_PROBE.EXISTS } : { kind: REMOTE_BRANCH_PROBE.ABSENT };
  }

  /**
   * Containment read: is the local branch's head an ancestor of the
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
    await this.fetchBranchRef(localPath, branch, opts).catch(() => undefined);
    return await this.git(['-C', localPath, 'merge-base', '--is-ancestor', branch, `origin/${branch}`])
      .then(() => true)
      .catch(() => false);
  }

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
  async diffShaRange(dir: string, fromSha: string, toSha: string): Promise<ShaRangeDiff> {
    BranchNameValidator.rejectInvalidShape(fromSha);
    BranchNameValidator.rejectInvalidShape(toSha);
    return this.diffStatRaw(['-C', dir], [fromSha, toSha]);
  }

  /**
   * The working tree's uncommitted diff against a ref/SHA — tracked
   * modifications AND untracked files. Staged through a throwaway index
   * (`GIT_INDEX_FILE`), so the worktree's own index is never touched — the
   * capture stays read-only to the worktree's git state.
   */
  async worktreeDiff(dir: string, baseRef: string): Promise<ShaRangeDiff> {
    BranchNameValidator.rejectInvalidShape(baseRef);
    const tmpIndex = path.join(os.tmpdir(), `devflow-wtindex-${randomUUID()}`);
    const env = { GIT_INDEX_FILE: tmpIndex };
    try {
      await this.git(['-C', dir, 'read-tree', 'HEAD'], { env });
      await this.git(['-C', dir, 'add', '-A', '--'], { env });
      return await this.diffStatRaw(['-C', dir], ['--cached', baseRef], { env });
    } finally {
      await fs.promises.rm(tmpIndex, { force: true });
    }
  }
}

/** Shared local-git instance (stateless). */
export const localGit = new LocalGit();
