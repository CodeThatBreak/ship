import 'server-only';

export type DepStrategy = 'clone' | 'store-install' | 'install' | 'command' | 'none';

export interface DepPolicy {
  strategy: DepStrategy;
  /** shell command for "command" / "install" / "store-install" (run in the worktree root) */
  command?: string;
  /** bounded execution for the strategy's command (ms) */
  timeoutMs?: number;
  /** "clone": dep directories copied hub → worktree (instant CoW when the fs allows) */
  depDirs?: string[];
  /** "clone": the lockfile whose hub/worktree hashes gate the copy (executor-checked) */
  lockfile?: string;
  /** "clone": executed instead when the hub's dep state can't be trusted for a copy */
  fallback?: DepPolicy;
  /** which rule produced this policy — lifecycle events + dry-run reporting */
  source: string;
}

/** Per-repo overrides (columns on the repos table; all optional). */
export interface RepoDepOverrides {
  installCommand?: string | null;
  skipInstall?: boolean | number | null;
  setupCommand?: string | null;
  syncPaths?: string | null;
  sharedDirs?: string | null;
}
