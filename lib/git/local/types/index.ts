import 'server-only';

/** One file entry in a parsed git diff. */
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
  /** the branch's commit SHA — the diff fact's head anchor */
  headSha: string;
  stat: string;
  raw: string;
  /** origin/<branch> exists at all — not that it is current (see unpushedAhead) */
  pushed: boolean;
}

/** Stat + raw patch pair returned by the SHA/worktree diff reads. */
export interface ShaRangeDiff {
  stat: string;
  raw: string;
}

/** Result of `LocalGit.diffBranch`: parsed per-file diff plus summary views and the head anchor. */
export interface DiffBranchResult extends ShaRangeDiff {
  files: DiffFile[];
  headSha: string;
}

/** Options for `LocalGit.localBranchState`. */
export interface LocalBranchStateOptions {
  /** When false, skip the expensive diff payload (`raw`/`stat` stay empty). */
  includeDiff?: boolean;
}

/** The three outcomes of a remote-branch fetch-probe (T18): the ref was
 *  fetched and resolves; the fetch proved the ref absent; or the fetch itself
 *  failed (network/auth/timeout) and nothing is known about the ref. */
export const REMOTE_BRANCH_PROBE = {
  EXISTS: 'exists',
  ABSENT: 'absent',
  FETCH_FAILED: 'fetch-failed',
} as const;

/** Typed fetch-probe result — `fetch-failed` carries the git error detail so
 *  callers can classify it as transient infra instead of a deleted branch. */
export type RemoteBranchProbe =
  | { kind: (typeof REMOTE_BRANCH_PROBE)['EXISTS'] }
  | { kind: (typeof REMOTE_BRANCH_PROBE)['ABSENT'] }
  | { kind: (typeof REMOTE_BRANCH_PROBE)['FETCH_FAILED']; detail: string };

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
