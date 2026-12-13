import { WORKTREE_DEPS_STEP_CODES, type WorktreeDepsStepKey } from '@/constants/eventCodes';

/**
 * The dep-setup pipeline's steps as the tracker renders them: the step
 * identity rides the per-step event code (`worktree.deps_<step>_*` — see
 * `WORKTREE_DEPS_STEP_CODES` in `constants/eventCodes.ts`), and this module
 * maps a code back to its step + lifecycle phase and its display label.
 */
export type DepsStepKey = WorktreeDepsStepKey;

export const DEPS_STEP_LABEL: Record<DepsStepKey, string> = {
  shared_dirs: 'Shared dirs',
  config_sync: 'Config sync',
  cache_copy: 'Cache copy',
  install: 'Dependency install',
  setup_command: 'Setup command',
};

export type DepsStepLifecycle = { step: DepsStepKey; phase: 'started' | 'finished' };

const LIFECYCLE_BY_CODE: ReadonlyMap<string, DepsStepLifecycle> = (() => {
  const byCode = new Map<string, DepsStepLifecycle>();
  const entries = Object.entries(WORKTREE_DEPS_STEP_CODES) as Array<
    [DepsStepKey, (typeof WORKTREE_DEPS_STEP_CODES)[DepsStepKey]]
  >;
  for (const [step, codes] of entries) {
    byCode.set(codes.started, { step, phase: 'started' });
    byCode.set(codes.finished, { step, phase: 'finished' });
  }
  return byCode;
})();

/** The step lifecycle a coded feed row belongs to; undefined for any other code. */
export const depsStepLifecycleOf = (code: string | null | undefined): DepsStepLifecycle | undefined =>
  code == null ? undefined : LIFECYCLE_BY_CODE.get(code);
