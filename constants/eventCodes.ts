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
  // the dep-setup pipeline's per-step lifecycle (`data.step` = the closed
  // SetupStepKey — shared_dirs | config_sync | cache_copy | install |
  // setup_command): the tracker renders "which step of the setup is running"
  WORKTREE_DEPS_STEP_STARTED: 'worktree.deps_step_started',
  WORKTREE_DEPS_STEP_FINISHED: 'worktree.deps_step_finished',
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
  VERIFY_FIX_STARTED: 'verify_fix.started',
  SANDBOX_RESTARTED_FOR_FIX: 'sandbox.restarted_for_fix',
  SANDBOX_HEALTHY_AFTER_FIX: 'sandbox.healthy_after_fix',
} as const;

export type EventCode = (typeof EVENT_CODE)[keyof typeof EVENT_CODE];
