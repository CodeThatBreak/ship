/**
 * Machine-readable event codes the engine stamps onto feed events
 * (docs/plans/event-codes-plan.md): a dot-namespaced `<domain>.<fact>`
 * discriminator within the coarse event `type`, so classification never
 * depends on regexes over human-readable message text. Start/finish pairs
 * suffix `.started` / `.finished` / `.errored`; the code itself encodes the
 * phase. Open vocabulary — only codes with a consumer (engine or UI) get
 * authored; new codes are added as named constants, never raw literals at
 * emit sites. Correlation + attempt scoping ride the sibling `correlationId`
 * and `attemptId` columns.
 *
 * Client-safe: must not import from `lib/` or any server-only module.
 */
export const EVENT_CODE = {
  AGENT_RUN_STARTED: 'agent_run.started',
  AGENT_RUN_FINISHED: 'agent_run.finished',
  AGENT_RUN_ERRORED: 'agent_run.errored',
  WORKTREE_SETUP_STARTED: 'worktree.setup_started',
  WORKTREE_READY: 'worktree.ready',
  WORKTREE_CHECKOUT: 'worktree.checkout',
  WORKTREE_SETUP_FAILED: 'worktree.setup_failed',
  WORKTREE_DEPS_STARTED: 'worktree.deps_started',
  WORKTREE_DEPS_READY: 'worktree.deps_ready',
  WORKTREE_DEPS_FAILED: 'worktree.deps_failed',
  // the dep-setup pipeline's per-step lifecycle (one started/finished pair
  // per SetupStepKey — see WORKTREE_DEPS_STEP_CODES below): the tracker
  // renders "which step of the setup is running"
  WORKTREE_DEPS_SHARED_DIRS_STARTED: 'worktree.deps_shared_dirs_started',
  WORKTREE_DEPS_SHARED_DIRS_FINISHED: 'worktree.deps_shared_dirs_finished',
  WORKTREE_DEPS_CONFIG_SYNC_STARTED: 'worktree.deps_config_sync_started',
  WORKTREE_DEPS_CONFIG_SYNC_FINISHED: 'worktree.deps_config_sync_finished',
  WORKTREE_DEPS_CACHE_COPY_STARTED: 'worktree.deps_cache_copy_started',
  WORKTREE_DEPS_CACHE_COPY_FINISHED: 'worktree.deps_cache_copy_finished',
  WORKTREE_DEPS_INSTALL_STARTED: 'worktree.deps_install_started',
  WORKTREE_DEPS_INSTALL_FINISHED: 'worktree.deps_install_finished',
  WORKTREE_DEPS_SETUP_COMMAND_STARTED: 'worktree.deps_setup_command_started',
  WORKTREE_DEPS_SETUP_COMMAND_FINISHED: 'worktree.deps_setup_command_finished',
  WORKTREE_REMOVED: 'worktree.removed',
  SANDBOX_PROVISIONING: 'sandbox.provisioning',
  // the provisioning sub-phases (the phase tracker's begin markers) — the
  // timeline renders pull/install/create/start as the bring-up's own steps
  SANDBOX_PULL_STARTED: 'sandbox.pull_started',
  SANDBOX_INSTALL_STARTED: 'sandbox.install_started',
  SANDBOX_CREATE_STARTED: 'sandbox.create_started',
  SANDBOX_START_STARTED: 'sandbox.start_started',
  // the health wait's failure signals — the throttle bounds the probe rows,
  // the timeout/boot-failure codes are the step's terminal markers
  SANDBOX_HEALTH_PROBE_FAILED: 'sandbox.health_probe_failed',
  SANDBOX_HEALTH_TIMEOUT: 'sandbox.health_timeout',
  SANDBOX_BOOT_FAILED: 'sandbox.boot_failed',
  SANDBOX_READY: 'sandbox.ready',
  VERIFY_ATTEMPT_FINISHED: 'verify.attempt_finished',
  VERIFY_PREVIEW_FAILED: 'verify.preview_failed',
  VERIFY_FIX_STARTED: 'verify_fix.started',
  SANDBOX_RESTARTED_FOR_FIX: 'sandbox.restarted_for_fix',
  SANDBOX_HEALTHY_AFTER_FIX: 'sandbox.healthy_after_fix',
} as const;

export type EventCode = (typeof EVENT_CODE)[keyof typeof EVENT_CODE];

/**
 * The dep-setup pipeline's step → lifecycle-code pair (keys are the pure
 * layer's `SetupStepKey` literals): the engine emitter indexes it by the
 * step event, and the UI derives the step from the code — the step identity
 * lives in the code, never in `data`. Adding a pipeline step requires an
 * entry here, which the emitter's exhaustive indexing enforces.
 */
export const WORKTREE_DEPS_STEP_CODES = {
  shared_dirs: {
    started: EVENT_CODE.WORKTREE_DEPS_SHARED_DIRS_STARTED,
    finished: EVENT_CODE.WORKTREE_DEPS_SHARED_DIRS_FINISHED,
  },
  config_sync: {
    started: EVENT_CODE.WORKTREE_DEPS_CONFIG_SYNC_STARTED,
    finished: EVENT_CODE.WORKTREE_DEPS_CONFIG_SYNC_FINISHED,
  },
  cache_copy: {
    started: EVENT_CODE.WORKTREE_DEPS_CACHE_COPY_STARTED,
    finished: EVENT_CODE.WORKTREE_DEPS_CACHE_COPY_FINISHED,
  },
  install: {
    started: EVENT_CODE.WORKTREE_DEPS_INSTALL_STARTED,
    finished: EVENT_CODE.WORKTREE_DEPS_INSTALL_FINISHED,
  },
  setup_command: {
    started: EVENT_CODE.WORKTREE_DEPS_SETUP_COMMAND_STARTED,
    finished: EVENT_CODE.WORKTREE_DEPS_SETUP_COMMAND_FINISHED,
  },
} as const;

export type WorktreeDepsStepKey = keyof typeof WORKTREE_DEPS_STEP_CODES;
