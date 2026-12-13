/**
 * The worktree ensure's shared shapes (§2.4 — promoted from the verify panel
 * the moment a second consumer existed): every panel that renders a node which
 * ensures the flow's worktree (agent, build, script, resolve, verify) reads
 * the same facts and step status. Derived from the node's worktree-group
 * events only — no engine changes, no new routes.
 */
import type { DepsStepKey } from '../constants/depsSteps';

/** One dep-setup pipeline step, as observed (the per-step `worktree.deps_<step>_*` codes). */
export type WorktreeDepsStepRow = {
  id: string;
  step: DepsStepKey;
  startedAt: string;
  /** iso the step finished (null = still running, or the run died mid-step) */
  finishedAt: string | null;
  durationMs: number | null;
};

/** The worktree ensure's observable facts. */
export type WorktreeFacts = {
  branch: string | null;
  dir: string | null;
  /** created vs reused; null = the ready marker has not landed */
  reused: boolean | null;
  /** the repo opted out of worktrees — the flow binds the registered checkout */
  registeredCheckout: boolean;
  depsPolicy: string | null;
  depsActions: string | null;
  startedAt: string | null;
  readyAt: string | null;
  /** when the deps pass began (`worktree.deps_started`) — the pass runs
   *  strictly AFTER the binding marker, so `depsStartedAt > readyAt` marks a
   *  pass belonging to this ensure */
  depsStartedAt: string | null;
  /** when the deps pass landed (`deps_ready` / `deps_failed`) — null while
   *  install/setup-command is still running */
  depsOutcomeAt: string | null;
  /** the observed pipeline steps, oldest first */
  depsSteps: WorktreeDepsStepRow[];
  /** fatal setup failure — the node fails loudly here */
  fatalFailure: string | null;
  /** non-fatal deps failure — the run continues, the note rides the run prompt */
  depsFailure: string | null;
};

/** One stage's status in a run tracker — the same values the verify panel's
 *  step tracker uses. */
export type WorktreeStepStatus = 'done' | 'active' | 'pending' | 'failed' | 'skipped';
