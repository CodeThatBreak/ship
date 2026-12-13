/**
 * Client-safe mirror of the dep-setup pipeline's step keys (the pure layer's
 * `SetupStepKey` — `lib/git/worktrees/setup/`): the `worktree.deps_step_*`
 * events carry the key in `data.step`, and the tracker maps it to its label.
 */
export const DEPS_STEP = {
  SHARED_DIRS: 'shared_dirs',
  CONFIG_SYNC: 'config_sync',
  CACHE_COPY: 'cache_copy',
  INSTALL: 'install',
  SETUP_COMMAND: 'setup_command',
} as const;
export type DepsStepKey = (typeof DEPS_STEP)[keyof typeof DEPS_STEP];

export const DEPS_STEP_LABEL: Record<DepsStepKey, string> = {
  [DEPS_STEP.SHARED_DIRS]: 'Shared dirs',
  [DEPS_STEP.CONFIG_SYNC]: 'Config sync',
  [DEPS_STEP.CACHE_COPY]: 'Cache copy',
  [DEPS_STEP.INSTALL]: 'Dependency install',
  [DEPS_STEP.SETUP_COMMAND]: 'Setup command',
};

/** The pipeline's steps in execution order (the executor's fixed sequence). */
export const DEPS_STEP_ORDER: readonly DepsStepKey[] = [
  DEPS_STEP.SHARED_DIRS,
  DEPS_STEP.CONFIG_SYNC,
  DEPS_STEP.CACHE_COPY,
  DEPS_STEP.INSTALL,
  DEPS_STEP.SETUP_COMMAND,
];

/** Narrowing guard: the wire value is untyped JSONB (`data.step`), so only
 *  real members count — anything else renders nothing rather than guessing. */
const DEPS_STEP_VALUES: ReadonlySet<string> = new Set(Object.values(DEPS_STEP));
export const isDepsStepKey = (value: string): value is DepsStepKey => DEPS_STEP_VALUES.has(value);
