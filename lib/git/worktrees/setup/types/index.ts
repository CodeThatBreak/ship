import 'server-only';

import type { DepPolicy, RepoDepOverrides } from '../../../depPolicy/types/index';

/** The setup pipeline's steps, in execution order (worktreeSetup.run). */
export type SetupStepKey = 'shared_dirs' | 'config_sync' | 'cache_copy' | 'install' | 'setup_command';

/** A structured step-lifecycle callback event (the engine maps it to the
 *  per-step coded feed events — `worktree.deps_<step>_started` / `.._finished`). */
export type SetupStepEvent =
  | { kind: 'started'; step: SetupStepKey }
  | { kind: 'finished'; step: SetupStepKey; durationMs: number };

export interface WorktreeSetupInput {
  /** the hub: the developer's real checkout (source of deps, config, caches) */
  hubPath: string;
  /** the flow's git worktree (setup target) */
  worktreePath: string;
  /** the resolved dependency-setup policy */
  policy: DepPolicy;
  /** untracked-config globs synced hub → worktree (copied, NEVER symlinked) */
  syncGlobs?: string[];
  /** per-repo `shared_dirs`: symlinked hub → worktree BEFORE setup */
  sharedDirs?: string[];
  /** warm caches copied from the hub when present (default: COMMON_CACHE_DIRS) */
  cacheDirs?: string[];
  /** per-repo `setup_command` escape valve — always runs after the strategy */
  setupCommand?: string | null;
  /** progress callback (the engine maps it to lifecycle events) */
  onEvent?: (message: string) => void;
  /** structured step lifecycle (the engine maps it to the per-step coded
   *  `worktree.deps_<step>_*` events); absent = no step events */
  onStep?: (event: SetupStepEvent) => void;
  /** when aborted, setup commands are killed as a process group */
  signal?: AbortSignal;
}

export interface WorktreeSetupResult {
  /** false = non-fatal: the caller surfaces `error` to the agent's prompt */
  ok: boolean;
  error?: string;
  /** human-readable summary of what ran (lifecycle events) */
  actions: string[];
}

export interface WorktreeSetupProbeResult {
  /** false = the worktree create or the setup failed (see `error`) */
  ok: boolean;
  error?: string;
  /** what the REAL setup did (lifecycle-action strings, in order) */
  actions: string[];
  /** the throwaway worktree (present whenever it got created, even on failure) */
  worktree?: string;
  branch?: string;
  /** set when the post-run cleanup couldn't fully finish (surfaced, not swallowed) */
  cleanup?: string;
  durationMs: number;
}

export interface WorktreeSetupProbeInput {
  /** the hub: the developer's real checkout the probe sets up from */
  hubPath: string;
  /** the same overrides shape the engine maps from the repo row */
  overrides?: RepoDepOverrides | null;
  /** base ref the throwaway branch starts from (the form's default branch) */
  base?: string;
  /** the dir the throwaway worktree is created in (the DevFlow workspace — sweep-compatible) */
  baseDir: string;
  /** `git worktree add` timeout override (ms) for very large checkouts */
  addTimeoutMs?: number;
  /** live progress (each setup step, worktree create and cleanup) — streamed to the form */
  onEvent?: (message: string) => void;
  /** when aborted, the setup pipeline's steps are stopped (commands killed,
   *  copies abandoned) and no further steps run; the throwaway worktree is
   *  still removed. `createWorktree` itself takes no signal — its own
   *  timeout bounds it. */
  signal?: AbortSignal;
}

/** Ambient facts every step needs (resolved once by WorktreeSetup.run). */
export interface SetupContext {
  hub: string;
  wt: string;
  emit: (message: string) => void;
  signal?: AbortSignal;
}
