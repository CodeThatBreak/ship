import 'server-only';

import fs from 'fs';
import path from 'path';
import { pinnedProcessService } from '../../composition/processServices';
import { moduleLogger } from '../../logging/logger';
import { BaseRef } from '../baseRef';
import { BranchNameValidator } from '../branchNameValidator';
import { refspecFor } from '../remoteRefspec';
import { GitCommandError } from '../commandExecutor/errors/gitCommandError';
import {
  GIT_COMMAND_TIMEOUT_MS,
  GIT_FETCH_TIMEOUT_MS,
  GIT_WORKTREE_ADD_TIMEOUT_MS,
  MAX_GIT_BUFFER,
} from '../commandExecutor/constants/index';
import { GitCommandExecutor, gitCommandExecutor } from '../commandExecutor/gitCommandExecutor';
import type { GitCommandResult } from '../commandExecutor/types/index';
import type {
  CreateWorktreeInput,
  GitWorktreeInfo,
  PreflightResult,
  RemoveWorktreeInput,
  WorktreeCreateResult,
  WorktreeRemovalResult,
} from './types/index';
import { parseWorktreeList, worktreeBranchName } from './utils/parseWorktreeList';
import { containsPath, isDangerousWorktreeRemovalPath, samePath } from './utils/worktreePaths';

const logger = moduleLogger('worktrees');

/**
 * Git worktree mechanics — a PURE layer: plain inputs (repo path, branch, dir),
 * plain results. No db / engine / framework imports here; the engine-side
 * manager (lib/engine/worktree-lifecycle.ts) owns the flow ↔ worktree binding.
 *
 * Patterns ported from Orca's production worktree implementation:
 *  - listing via `--porcelain -z`, parsed once, coalesced per repo, STRICT
 *    (a failed listing must never surface as an authoritative empty list —
 *    callers would prune live worktrees with it)
 *  - every create is verified with a strict re-list, with a direct probe of
 *    the created path as fallback (a successful `worktree add` exit code is
 *    not proof — timing, maintenance locks)
 *  - removal preflight is an ordered gate: registered? → dangerous-path
 *    refusal → nested-worktree refusal → dirty report; branch cleanup is
 *    separate and merged-only by default
 */
export class Worktrees {
  constructor(private readonly gitExec: GitCommandExecutor = gitCommandExecutor) {}

  /** One in-flight scan per repo — concurrent callers share the same git exec. */
  private readonly inflight = new Map<string, Promise<GitWorktreeInfo[]>>();
  /** Serialize create/switch/remove for one worktree directory. */
  private readonly dirChains = new Map<string, Promise<void>>();

  private async withDirLock<T>(dir: string, fn: () => Promise<T>): Promise<T> {
    const key = path.resolve(dir);
    const prev = this.dirChains.get(key) ?? Promise.resolve();
    const run = prev.then(fn, fn);
    const tail = run.then(
      () => undefined,
      () => undefined
    );
    this.dirChains.set(key, tail);
    // the entry exists only as a serialization handle — once this chain settles
    // and no newer call has replaced it, drop it so the map can't grow unbounded
    void tail.then(() => {
      if (this.dirChains.get(key) === tail) this.dirChains.delete(key);
    });
    return run;
  }

  /**
   * List a repo's worktrees. STRICT: throws on git failure — a failed scan must
   * never be published as an empty list (it would make sweepers prune live
   * worktrees). Callers decide how to soften.
   */
  async listWorktrees(repoPath: string, opts?: { fresh?: boolean }): Promise<GitWorktreeInfo[]> {
    const key = path.resolve(repoPath);
    if (!opts?.fresh) {
      const existing = this.inflight.get(key);
      if (existing) return existing;
    }
    const scan = (async () => {
      const { stdout } = await this.git(['-C', repoPath, 'worktree', 'list', '--porcelain', '-z'], {
        timeout: GIT_COMMAND_TIMEOUT_MS,
        maxBuffer: MAX_GIT_BUFFER,
      });
      return parseWorktreeList(stdout, { nulDelimited: true });
    })().finally(() => this.inflight.delete(key));
    this.inflight.set(key, scan);
    return scan;
  }

  /** Drop stale worktree registrations (directories deleted behind git's back). */
  async pruneWorktrees(repoPath: string): Promise<void> {
    await this.git(['-C', repoPath, 'worktree', 'prune'], { timeout: GIT_COMMAND_TIMEOUT_MS });
  }

  /**
   * Create (or reuse) a git worktree at `dir` with `branch` checked out.
   *
   * Base resolution: `origin/<base>` → `<base>` → `origin/master` → `master`
   * (the same chain localBranchState uses) — the worktree bases off the freshest
   * available snapshot of the repo's default branch.
   *
   * Origin-only external branches (no `refs/heads/<branch>`) are ADOPTED, not
   * fabricated: a bounded best-effort fetch, then — when `refs/remotes/origin/
   * <branch>` exists — `worktree add --track -b <branch> <dir> origin/<branch>`,
   * a local branch with the external branch's name carrying its commits
   * (resolve D-R1). A failed fetch just misses the probe and keeps today's
   * create-new behavior.
   *
   * Side effects (best-effort, warn-only, per Orca): `branch.<branch>.base`
   * provenance config (create-new path only — an adopted branch has no
   * fabricated lineage) + `push.autoSetupRemote=true` so the first plain push
   * from a fresh worktree branch just works.
   */
  async createWorktree(input: CreateWorktreeInput): Promise<WorktreeCreateResult> {
    return this.withDirLock(input.dir, () => this.createWorktreeUnlocked(input));
  }

  private async createWorktreeUnlocked(input: CreateWorktreeInput): Promise<WorktreeCreateResult> {
    const { repoPath, dir, branch } = input;
    await BranchNameValidator.assertValid(branch);
    const worktrees = await this.listWorktrees(repoPath);
    const existing = worktrees.find(w => !w.isMainWorktree && samePath(w.path, dir));

    if (existing) {
      const sw = await this.switchWorktreeBranch(dir, branch, input.base);
      if (!sw.switched && sw.headBranch !== branch) {
        throw new Error(`cannot switch worktree to ${branch}: ${sw.reason ?? 'branch switch refused'}`);
      }
      return { dir, branch, headBranch: sw.headBranch, base: null, reused: true };
    }

    // the dir must not exist for `worktree add` — clear orphaned leftovers
    this.prepareDir(dir, worktrees);

    let base: string | null = null;
    if (await this.refExists(repoPath, `refs/heads/${branch}`)) {
      // branch already exists (e.g. a crashed run left it with commits) — check it out
      await this.gitWorktreeAdd(repoPath, [dir, '--end-of-options', branch], input.addTimeoutMs);
    } else {
      // origin-only external branch (resolve D-R1): before fabricating a fresh
      // branch off base — silent wrong work, the worst failure class — fetch
      // and probe the remote ref; present → a local branch with the external
      // branch's NAME, tracking origin, carrying its commits
      await this.fetchBranchBestEffort(repoPath, branch);
      if (await this.refExists(repoPath, `refs/remotes/origin/${branch}`)) {
        base = `origin/${branch}`;
        // no `--track`: on a narrow clone git refuses to point a new branch at
        // an `origin/<branch>` that sits outside the configured refspec ("is not
        // a branch"). The worktree still starts on the remote branch's commits;
        // the first push sets the upstream via push.autoSetupRemote
        await this.gitWorktreeAdd(repoPath, ['-b', branch, dir, base], input.addTimeoutMs);
      } else {
        base = await this.resolveBaseRef(repoPath, input.base);
        // --no-track: don't inherit the base's upstream (status would misreport
        // "behind by N" pre-push; the first push sets tracking via autoSetupRemote)
        await this.gitWorktreeAdd(repoPath, ['--no-track', '-b', branch, dir, base], input.addTimeoutMs);
        await this.setBranchBaseConfig(repoPath, branch, base);
      }
    }
    await this.setPushAutoSetupRemote(repoPath);

    // strict verification: a successful exit code is not proof the checkout landed
    const verified = await this.verifyCreated(repoPath, dir, branch);
    if (!verified) {
      throw new Error(`worktree at ${dir} could not be verified after creation`);
    }
    return { dir, branch, headBranch: branch, base, reused: false };
  }

  /**
   * Ordered removal preflight — every gate throws/refuses BEFORE git runs:
   * fresh strict re-list → registered? → dangerous path? → main worktree? →
   * contains a nested registered worktree? → dirty report.
   */
  async preflightRemoval(input: {
    repoPath: string;
    wtPath: string;
    /** the user's home dir (removal-target guard) */
    home?: string;
  }): Promise<PreflightResult> {
    const { repoPath, wtPath, home } = input;
    // 1. fresh strict re-list; refuse unregistered paths outright
    const worktrees = await this.listWorktrees(repoPath, { fresh: true });
    const wt = worktrees.find(w => samePath(w.path, wtPath));
    if (!wt) {
      return { ok: false, dirty: false, reason: `worktree is no longer registered with git: ${wtPath}` };
    }
    // 2. dangerous paths: never remove the repo itself, the fs root, a path that
    //    CONTAINS the repo (repo nested inside the worktree), or the home dir
    if (isDangerousWorktreeRemovalPath(wtPath, repoPath, home)) {
      return { ok: false, dirty: false, reason: `refusing to remove protected path: ${wtPath}` };
    }
    if (wt.isMainWorktree) {
      return { ok: false, dirty: false, reason: 'refusing to remove the main working tree' };
    }
    // 3. `git worktree remove --force` treats nested worktrees as ordinary
    //    untracked dirs — their files would be deleted while git keeps a
    //    prunable child registration
    const nested = worktrees.find(w => !samePath(w.path, wtPath) && containsPath(wtPath, w.path));
    if (nested) {
      return {
        ok: false,
        dirty: false,
        reason: `refusing to remove ${wtPath}: it contains a nested worktree ${nested.path}`,
      };
    }
    // 4. dirty report (last gate; informational — the caller decides on force)
    const dirty = await this.isWorktreeDirty(wtPath);
    return { ok: true, dirty, worktree: wt };
  }

  /**
   * Remove a worktree: preflight → `git worktree remove` → fs fallback →
   * optional merged-only branch delete. The caller is responsible for
   * crash-safety records (the engine manager persists one before calling).
   */
  async removeWorktree(input: RemoveWorktreeInput): Promise<WorktreeRemovalResult> {
    return this.withDirLock(input.wtPath, () => this.removeWorktreeUnlocked(input));
  }

  private async removeWorktreeUnlocked(input: RemoveWorktreeInput): Promise<WorktreeRemovalResult> {
    const { repoPath, wtPath, force } = input;
    const preflight = await this.preflightRemoval({ repoPath, wtPath, home: input.home });
    if (!preflight.ok) throw new Error(preflight.reason ?? 'worktree removal refused by preflight');
    if (preflight.dirty && !force) {
      throw new Error(`worktree ${wtPath} has uncommitted changes. Pass force to remove anyway`);
    }

    let gitRemoved = false;
    try {
      await this.git(['-C', repoPath, 'worktree', 'remove', wtPath, '--force'], {
        timeout: GIT_COMMAND_TIMEOUT_MS,
        maxBuffer: MAX_GIT_BUFFER,
      });
      gitRemoved = true;
    } catch {
      /* fall through to the fs fallback */
    }
    if (!fs.existsSync(wtPath)) {
      gitRemoved = true; // registration prune may lag; the dir is what matters
    }
    if (!gitRemoved) {
      try {
        // async rm: a full checkout is a huge recursive delete — the sync form
        // would block the event loop for its entire duration
        await fs.promises.rm(wtPath, { recursive: true, force: true });
      } catch (e: unknown) {
        throw new Error(`could not remove worktree dir ${wtPath}: ${e instanceof Error ? e.message : e}`);
      }
      // a fs-only removal (timed-out or refused git remove) leaves the git
      // registration behind as a prunable ghost — prune it so the branch
      // delete below is judged against real registrations, not the ghost
      await this.pruneWorktrees(repoPath);
    }

    const result: WorktreeRemovalResult = { removed: true, dirGone: !fs.existsSync(wtPath), dirty: preflight.dirty };
    if (input.deleteBranch) {
      // the checked-out branch from the PRE-removal listing — after removal the
      // registration is gone from git, so this is the last chance to know it
      const branch = preflight.worktree ? worktreeBranchName(preflight.worktree) : null;
      if (branch) {
        const deletion = await this.deleteBranchAfterRemoval(repoPath, branch, !!input.forceBranchDelete);
        result.branchDeleted = deletion.deleted;
        result.branchKeptReason = deletion.reason;
      }
    }
    return result;
  }

  // ── internals ─────────────────────────────────────────────────────────────

  /** Prepare the target dir: gone, empty, or an orphaned-worktree dir → clean. */
  private prepareDir(dir: string, worktrees: GitWorktreeInfo[]): void {
    if (!fs.existsSync(dir)) return;
    if (worktrees.some(w => samePath(w.path, dir))) return; // registered → handled above
    const dotGit = path.join(dir, '.git');
    const empty = fs.statSync(dir).isDirectory() && fs.readdirSync(dir).length === 0;
    const orphanedWorktree = fs.existsSync(dotGit) && fs.lstatSync(dotGit).isFile();
    if (empty || orphanedWorktree) {
      fs.rmSync(dir, { recursive: true, force: true });
      return;
    }
    throw new Error(`refusing to create a worktree over non-empty dir ${dir}`);
  }

  private async gitWorktreeAdd(
    repoPath: string,
    args: string[],
    timeoutMs: number = GIT_WORKTREE_ADD_TIMEOUT_MS
  ): Promise<void> {
    try {
      await this.git(['-C', repoPath, 'worktree', 'add', ...args], {
        timeout: timeoutMs,
        maxBuffer: MAX_GIT_BUFFER,
      });
    } catch (e: unknown) {
      if (e instanceof GitCommandError && e.killed) {
        const last = e.stderr.trim().slice(-200);
        throw new Error(
          `git worktree add timed out after ${Math.round(timeoutMs / 1000)}s. ` +
            `Raise the repo's worktree timeout in Settings for very large checkouts` +
            (last ? ` (last output: ${last})` : '')
        );
      }
      const msg = e instanceof GitCommandError ? e.message : String(e);
      throw new Error(`git worktree add failed: ${msg.trim().slice(0, 500)}`);
    }
  }

  /** Resolve the base ref through the shared candidate chain (never the hub HEAD). */
  private async resolveBaseRef(repoPath: string, base?: string): Promise<string> {
    return BaseRef.resolve(ref => this.refExists(repoPath, ref), base);
  }

  /**
   * Best-effort fetch of one branch from origin (resolve D-R1/D-R2): bounded
   * like the file's other git calls; failure is tolerated — the remote-ref
   * probe below just misses. The user's hub remote and their credentials —
   * the same trust model as the first origin push attempt.
   */
  private async fetchBranchBestEffort(cwd: string, branch: string): Promise<void> {
    // explicit refspec, not a bare branch name: a narrow clone (a single-branch
    // checkout is common) fetches a named branch into FETCH_HEAD only, leaving
    // `refs/remotes/origin/<branch>` absent — the probe below would miss and
    // the adoption would silently degrade to a fabricated branch
    await this.git(['-C', cwd, 'fetch', 'origin', '--end-of-options', refspecFor(branch)], {
      timeout: GIT_FETCH_TIMEOUT_MS,
    }).catch(() => {});
  }

  /**
   * Make sure `branch` exists locally in a plain checkout — the registered-repo
   * path a repo with worktrees disabled binds directly. That path has no
   * `worktree add` to fabricate the flow's branch, so without this the run's
   * checkout finds the branch nowhere: not local, not on origin, and git has
   * nothing to start it from. An origin-only branch is left to the caller's
   * checkout (git adopts it off the fetched remote ref); a branch that exists
   * nowhere is created here, pointing at the resolved base. The working tree is
   * never touched — the checkout that starts the run stays the caller's job.
   */
  async ensureBranchExists(dir: string, branch: string, base?: string): Promise<void> {
    await BranchNameValidator.assertValid(branch);
    if (await this.refExists(dir, `refs/heads/${branch}`)) return;
    await this.fetchBranchBestEffort(dir, branch);
    if (await this.refExists(dir, `refs/remotes/origin/${branch}`)) return;
    const baseRef = await this.resolveBaseRef(dir, base);
    // --no-track mirrors the worktree create path: the first push sets the
    // upstream through push.autoSetupRemote, so nothing inherits the base's
    await this.git(['-C', dir, 'branch', '--no-track', '--end-of-options', branch, baseRef], {
      timeout: GIT_COMMAND_TIMEOUT_MS,
    });
    await this.setBranchBaseConfig(dir, branch, baseRef);
  }

  private async refExists(repoPath: string, ref: string): Promise<boolean> {
    try {
      await this.git(['-C', repoPath, 'rev-parse', '--verify', '--quiet', ref]);
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Switch a reused worktree to the requested branch: check it out when it
   * exists, else create it from the resolved base. Best-effort — a failed switch
   * leaves the worktree on its current branch (the agent's prompt covers branch
   * creation; localAgent.ensureBranch is the second line of defense).
   */
  private async switchWorktreeBranch(
    dir: string,
    branch: string,
    base?: string
  ): Promise<{ headBranch: string; switched: boolean; reason?: string }> {
    const cur = await this.headBranch(dir);
    if (cur === branch) return { headBranch: branch, switched: true };
    if (await this.isWorktreeDirty(dir)) {
      return {
        headBranch: cur ?? branch,
        switched: false,
        reason: 'worktree has uncommitted changes',
      };
    }
    try {
      if (await this.refExists(dir, `refs/heads/${branch}`)) {
        await this.git(['-C', dir, 'switch', '--end-of-options', branch], { timeout: GIT_COMMAND_TIMEOUT_MS });
        return { headBranch: branch, switched: true };
      }
      // origin-only external branch (resolve D-R2): the same fallback as the
      // create path — fetch (the worktree shares the hub's object database and
      // remote config), probe the remote ref, then track it instead of
      // fabricating a fresh branch off base
      await this.fetchBranchBestEffort(dir, branch);
      if (await this.refExists(dir, `refs/remotes/origin/${branch}`)) {
        // no `--track`: pointing a new branch at `origin/<branch>` fails on a
        // narrow clone ("is not a branch" — the ref exists but sits outside the
        // configured refspec). Nothing here reads the upstream: pushes rely on
        // push.autoSetupRemote, and branch state is diffed against the base ref
        await this.git(['-C', dir, 'switch', '-c', branch, '--end-of-options', `origin/${branch}`], {
          timeout: GIT_COMMAND_TIMEOUT_MS,
        });
        return { headBranch: branch, switched: true };
      }
      const baseRef = await this.resolveBaseRef(dir, base);
      await this.git(['-C', dir, 'switch', '-c', branch, '--end-of-options', baseRef], { timeout: GIT_COMMAND_TIMEOUT_MS });
      return { headBranch: branch, switched: true };
    } catch (e: unknown) {
      const reason = e instanceof Error ? e.message : String(e);
      const head = (await this.headBranch(dir)) ?? cur ?? branch;
      return { headBranch: head, switched: false, reason };
    }
  }

  /** The checked-out branch of a worktree/repo dir, or null when detached (or git failed). */
  async headBranch(dir: string): Promise<string | null> {
    try {
      const { stdout } = await this.git(['-C', dir, 'rev-parse', '--abbrev-ref', 'HEAD']);
      const b = stdout.trim();
      return b && b !== 'HEAD' ? b : null;
    } catch {
      return null;
    }
  }

  /** Durable provenance: what the branch was created from (used for diffs/rebase/branch cleanup). */
  private async setBranchBaseConfig(repoPath: string, branch: string, base: string): Promise<void> {
    const key = `branch.${branch}.base`;
    try {
      await this.git(['-C', repoPath, 'config', '--local', '--replace-all', key, base]);
    } catch (e: unknown) {
      logger.warn({ err: e, key }, 'failed to set branch base config');
      // stale lineage must never be trusted: unset it when the write failed
      await this.git(['-C', repoPath, 'config', '--local', '--unset-all', key]).catch(() => {});
    }
  }

  /**
   * A first plain `git push` from a fresh worktree branch then creates and sets
   * origin/<branch> (git ≥2.37; older clients ignore it). Respects an explicit
   * user setting at any scope (`--get` semantics: exit 1 = unset).
   */
  private async setPushAutoSetupRemote(repoPath: string): Promise<void> {
    try {
      try {
        await this.git(['-C', repoPath, 'config', '--get', 'push.autoSetupRemote']);
        return; // already set anywhere — don't override the user's choice
      } catch (e: unknown) {
        // exit 1 = unset (expected); anything else is a real read failure
        const code = typeof e === 'object' && e !== null ? (e as { code?: unknown }).code : undefined;
        if (code !== 1) throw e;
      }
      await this.git(['-C', repoPath, 'config', '--local', 'push.autoSetupRemote', 'true']);
    } catch (e: unknown) {
      logger.warn({ err: e }, 'failed to set push.autoSetupRemote');
    }
  }

  /**
   * Prove the create landed: strict re-list first; when the listing omits the
   * new worktree (timing, maintenance locks), probe the created path directly —
   * rev-parse its HEAD, confirm the expected branch is checked out, and confirm
   * it shares this repo's object database. Returns false when unverifiable.
   */
  private async verifyCreated(repoPath: string, dir: string, branch: string): Promise<boolean> {
    try {
      const worktrees = await this.listWorktrees(repoPath, { fresh: true });
      if (worktrees.some(w => samePath(w.path, dir))) return true;
    } catch {
      /* fall through to the probe */
    }
    try {
      const { stdout: head } = await this.git(['-C', dir, 'rev-parse', '--verify', 'HEAD']);
      const { stdout: ref } = await this.git(['-C', dir, 'rev-parse', '--abbrev-ref', 'HEAD']);
      if (!head.trim() || ref.trim() !== branch) return false;
      // the probe's second opinion: the worktree must share the repo's common dir
      return samePath(await this.absoluteCommonDir(dir), await this.absoluteCommonDir(repoPath));
    } catch {
      return false;
    }
  }

  /**
   * The repo's shared `.git` dir as an absolute path. `--path-format=absolute`
   * (git ≥2.31) avoids the relative-to-cwd spelling older git prints; without
   * it, resolve against the run dir (NOT process.cwd() — that would silently
   * compare against the wrong repo).
   */
  private async absoluteCommonDir(dir: string): Promise<string> {
    try {
      const { stdout } = await this.git(['-C', dir, 'rev-parse', '--path-format=absolute', '--git-common-dir']);
      return stdout.trim();
    } catch {
      const { stdout } = await this.git(['-C', dir, 'rev-parse', '--git-common-dir']);
      return path.resolve(dir, stdout.trim());
    }
  }

  /**
   * Whether a worktree has any uncommitted/untracked change. Public so
   * adapters (flow worktree status, UI) reuse the exact check removal
   * preflight uses — including "unverifiable status counts as dirty".
   * `normal` still reports every untracked directory (enough for a boolean)
   * without enumerating every file in large generated/untracked trees.
   */
  async isWorktreeDirty(wtPath: string): Promise<boolean> {
    try {
      const { stdout } = await this.git(
        ['-C', wtPath, 'status', '--porcelain', '-z', '--untracked-files=normal', '--ignore-submodules=none'],
        { timeout: GIT_COMMAND_TIMEOUT_MS, maxBuffer: MAX_GIT_BUFFER }
      );
      return stdout.trim().length > 0;
    } catch {
      return true; // unverifiable status counts as dirty — never force silently
    }
  }

  /**
   * Branch cleanup is separate from worktree removal and MERGED-ONLY by default
   * (Orca semantics): unmerged commits are the work product and survive. The
   * merged proof runs against the branch's recorded base (`branch.<branch>.base`,
   * written at create) before falling back to HEAD.
   */
  private async deleteBranchAfterRemoval(
    repoPath: string,
    branch: string,
    force: boolean
  ): Promise<{ deleted: boolean; reason?: 'unmerged' | 'checked-out' | 'missing' }> {
    try {
      await BranchNameValidator.assertValid(branch);
      const branchRef = `refs/heads/${branch}`;
      if (!(await this.refExists(repoPath, branchRef))) return { deleted: false, reason: 'missing' };

      // fresh worktree registrations can still hold the branch → cannot delete
      try {
        const worktrees = await this.listWorktrees(repoPath, { fresh: true });
        if (worktrees.some(w => worktreeBranchName(w) === branch)) {
          return { deleted: false, reason: 'checked-out' };
        }
      } catch {
        /* strict listing failed — skip the guard, -d still refuses below */
      }

      let merged = false;
      const targets: string[] = [];
      try {
        const { stdout } = await this.git(['-C', repoPath, 'config', '--get', `branch.${branch}.base`]);
        if (stdout.trim()) targets.push(stdout.trim());
      } catch {
        /* no recorded base */
      }
      targets.push('HEAD');
      for (const target of targets) {
        try {
          const { stdout: oid } = await this.git(['-C', repoPath, 'rev-parse', '--verify', `${target}^{commit}`]);
          // exit 0 = the branch tip is an ancestor of the target → fully merged
          await this.git(['-C', repoPath, 'merge-base', '--is-ancestor', branchRef, oid.trim()]);
          merged = true;
          break;
        } catch {
          /* try next target */
        }
      }
      if (!merged && !force) return { deleted: false, reason: 'unmerged' };
      await this.git(['-C', repoPath, 'branch', force ? '-D' : '-d', branch]);
      return { deleted: true };
    } catch (e: unknown) {
      logger.warn({ err: e, branch }, 'branch cleanup failed');
      return { deleted: false };
    }
  }

  /** Run a git command (never hangs the engine: bounded timeouts). */
  private async git(
    args: string[],
    opts: { timeout?: number; maxBuffer?: number } = {}
  ): Promise<GitCommandResult> {
    return this.gitExec.run(args, opts);
  }
}

/**
 * Shared worktree mechanics. Process-pinned via the process-services
 * container (decision Q9): `dirChains` is a per-directory MUTEX serializing
 * create/switch/remove — per-module-graph copies would let two Next route
 * bundles run concurrent mutations on the same worktree directory. The
 * `inflight` scan map is only a benign coalescing cache that rides along.
 */
export const worktrees = pinnedProcessService('worktrees', () => new Worktrees());
