/**
 * The verify panel's derived shapes (client-safe): everything the panel
 * renders is computed from the node snapshot + the flow's event feed —
 * no engine changes, no new routes.
 */
import type { VerifyMode, VerifySeverity, VerifyStepId } from '../constants/verify';

/** The durable run progress (artifact meta = VerifyProgressSchema's shape,
 *  defensively narrowed — the wire value is untyped JSONB). */
export type VerifyProgressMeta = {
  phase: string | null;
  /** absolute epoch-ms deadline for the whole run; null until armed */
  deadlineAt: number | null;
  /** the fix budget already spent */
  fixes: number | null;
};

export type RunStepStatus = 'done' | 'active' | 'pending' | 'failed' | 'skipped';

export type RunStep = {
  id: VerifyStepId;
  status: RunStepStatus;
  /** what the stage is doing right now (e.g. "attempt 2", "fix run 1 of 3") */
  detail?: string;
};

/** One row of the attempt timeline — a completed verify signal. */
export type VerifyAttemptRow = {
  id: string;
  index: number;
  kind: 'command' | 'agent' | 'contract';
  createdAt: string;
  message: string;
  passed: boolean | null;
  /** command mode only */
  exitCode: number | null;
  durationSec: number | null;
  timedOut: boolean;
  stdoutTail: string | null;
  stderrTail: string | null;
  /** contract mode only: the output-contract violation's message */
  contractViolation: string | null;
};

/** The sandbox's observable facts, parsed from the run's lifecycle events. */
export type SandboxFacts = {
  image: string | null;
  baseUrl: string | null;
  /** the container name — on the wire in the provisioning event's data */
  container: string | null;
  /** when the provisioning event fired (iso) — the bring-up clock's start */
  provisionedAt: string | null;
  /** when the ready event fired (iso) — the bring-up clock's end */
  readyAt: string | null;
  /** the bring-up sub-phase starts (the `sandbox.*_started` codes), iso —
   *  the newest one is the phase the bring-up is in right now */
  phaseStarts: Partial<Record<'pull' | 'install' | 'create' | 'start', string>>;
  /** the health wait's terminal failures — null while it has not failed */
  healthTimeoutAt: string | null;
  bootFailedAt: string | null;
  /** the throttled probe-failure rows (oldest first) — the health step's
   *  "why isn't it passing" answer */
  probeFailures: Array<{ id: string; createdAt: string; detail: string }>;
};

/** The worktree ensure's observable facts (the phase before provisioning). */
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
  /** fatal setup failure — the node fails loudly here */
  fatalFailure: string | null;
  /** non-fatal deps failure — the run continues, the note rides the run prompt */
  depsFailure: string | null;
};

/** The health wait's live window — open while the app container is booting or
 *  re-probing (the engine's `awaitHealthy`), closed by the ready/healthy/
 *  timeout/boot-failure markers. */
export type HealthWindow = {
  /** the iso the window opened (app start / fix-restart marker) */
  startedAt: string;
  /** absolute epoch-ms the health budget expires at */
  deadlineAt: number;
};

/** One observed problem in the agent verdict's findings. */
export type AgentFinding = {
  severity: VerifySeverity;
  area: string;
  description: string;
  evidence: string;
};

/** The terminal verdict — `passed` null = the run failed without a verdict
 *  (infra error, contract violation, timeout before any attempt landed). */
export type VerifyVerdictInfo = {
  passed: boolean | null;
  /** watch mode (max_fix_attempts 0): a failed verdict rides a done outcome */
  watchMode: boolean;
};

/** The verify panel's mode context, derived once per render in VerifyView. */
export type VerifyModeInfo = {
  mode: VerifyMode;
  maxFixAttempts: number;
};

/** The sandbox-snapshot fields the deployment card reads (a structural subset
 *  of the client's `SandboxSnapshot` mirror — the util never imports the
 *  hook module). All null with no sandbox row. */
export type SandboxDeploymentSource = {
  status: string | null;
  baseUrl: string | null;
  containerName: string | null;
  provisionStartedAt: string | null;
  phase: string | null;
  spec: {
    image: string | null;
    containerPort: number | null;
    cpus: number | null;
    memoryMb: number | null;
  } | null;
};

/** The deployment card's facts: the allocated sandbox (image, container,
 *  URL, CPU/memory limits, ports, start command) resolved snapshot-first,
 *  then the run's lifecycle facts, then the node's configured defaults —
 *  the card renders before deploy (configured facts) and after teardown
 *  (historical facts) from this one shape. */
export type DeploymentFacts = {
  /** a sandbox row exists (or provisioning was observed) */
  deployed: boolean;
  /** the container can be reached at `url` right now */
  urlLive: boolean;
  url: string | null;
  image: string | null;
  container: string | null;
  /** the port the app listens on inside the container */
  containerPort: number | null;
  /** allocated CPU limit (the row's spec, else the engine default) */
  cpus: number;
  /** allocated memory limit in MB (the row's spec, else the engine default) */
  memoryMb: number;
  runCommand: string | null;
  /** the provisioning step running right now (null once live/terminal) */
  phase: string | null;
  /** when provisioning began (iso) — null before deploy */
  startedAt: string | null;
};
