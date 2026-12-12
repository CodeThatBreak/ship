import 'server-only';

/**
 * Git worktree info as git reports it from `git worktree list --porcelain`.
 */
export interface GitWorktreeInfo {
  /** absolute path git reports for the worktree (main worktree first) */
  path: string;
  /** HEAD oid ("" when unknown) */
  head: string;
  /** checked-out ref, e.g. "refs/heads/main"; "" when detached / bare */
  branch: string;
  isBare: boolean;
  isMainWorktree: boolean;
  locked: boolean;
  /** git ≥2.36: registration exists but the directory is gone */
  prunable: boolean;
}

export interface CreateWorktreeInput {
  /** the hub: the repo whose object database the worktree shares */
  repoPath: string;
  /** absolute dir for the new worktree (must live OUTSIDE the repo tree) */
  dir: string;
  branch: string;
  /** default branch name (or ref) to base on; resolved through a fallback chain */
  base?: string;
  /**
   * `git worktree add` timeout override (ms) for very large checkouts —
   * absent = the default (GIT_WORKTREE_ADD_TIMEOUT_MS).
   */
  addTimeoutMs?: number;
}

export interface WorktreeCreateResult {
  dir: string;
  branch: string;
  /** branch actually checked out after create/switch */
  headBranch: string;
  /**
   * The base ref the branch was created from (null when reused). On the
   * origin-only fallback this is `origin/<branch>` — the worktree tracks the
   * remote branch (adopted external lineage), not a branch fabricated off a
   * resolved base.
   */
  base: string | null;
  /** true when the dir already held a registered worktree (reused, not created) */
  reused: boolean;
}

export interface PreflightResult {
  /** false = refuse removal; `reason` says why */
  ok: boolean;
  reason?: string;
  /** the worktree has modified/untracked files (callers decide whether to force) */
  dirty: boolean;
  /** the registered worktree row (the checked-out branch is gone from git's listing after removal) */
  worktree?: GitWorktreeInfo;
}

export interface RemoveWorktreeInput {
  repoPath: string;
  wtPath: string;
  home?: string;
  /** remove even when the worktree is dirty (terminal-state cleanup) */
  force?: boolean;
  /** attempt a branch delete after removal (merged-only unless forceBranchDelete) */
  deleteBranch?: boolean;
  forceBranchDelete?: boolean;
}

export interface WorktreeRemovalResult {
  removed: boolean;
  /** git's registration + directory are both gone */
  dirGone: boolean;
  dirty?: boolean;
  /** outcome of the (optional) branch cleanup */
  branchDeleted?: boolean;
  branchKeptReason?: 'unmerged' | 'checked-out' | 'missing';
}
