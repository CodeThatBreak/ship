import 'server-only';

import type { SandboxPhaseValue } from '../constants/sandboxVocabulary';

/** Everything the provider needs to run the repo in isolation. */
export interface SandboxSpec {
  /** docker image, e.g. "node:22" */
  image: string;
  /** the flow's worktree dir, bind-mounted rw at /workspace */
  worktreeDir: string;
  /** container port the app listens on */
  containerPort: number;
  /** argv that starts the app inside the container */
  runCommand: string[];
  /** optional argv run BEFORE runCommand (deps install inside the container) */
  installCommand: string[] | null;
  /** env set inside the container (already allowlisted by the caller) */
  env: Record<string, string>;
  cpus: number;
  memoryMb: number;
}

/** A live sandbox as the manager sees it. */
export interface SandboxHandle {
  containerName: string;
  /** http://127.0.0.1:<assignedHostPort> — null until the port is known */
  baseUrl: string | null;
}

/** One provisioning step's wall-clock timing (the EventTiming contract). */
export interface SandboxPhaseTiming {
  startedAt: string;
  finishedAt: string;
  durationMs: number | null;
}

/** The `sandboxes.phases` JSONB payload: per-phase timing for completed steps. */
export type SandboxPhaseTimings = Partial<Record<SandboxPhaseValue, SandboxPhaseTiming>>;

/** The host → manager progress hook: called at each provisioning phase boundary. */
export type SandboxProgress = (phase: SandboxPhaseValue) => Promise<void> | void;

/**
 * The manager's per-ensure phase machine (one instance per provisioning
 * attempt): the host reports host-side steps (`pull`/`create`) through
 * {@link SandboxProgress}, in-container steps (`install`/`start`) arrive from
 * the worktree's phase marker, and `health` is the manager's own probe
 * window. `begin` is idempotent for the phase already running; `close`
 * records the active phase's EventTiming into the row and the feed.
 */
export interface SandboxPhaseTracker {
  begin(phase: SandboxPhaseValue, detail?: string): Promise<void>;
  close(): Promise<void>;
  progress: SandboxProgress;
}

export interface ExecResult {
  exitCode: number;
  stdout: string;
  stderr: string;
  timedOut: boolean;
  durationMs: number | null;
}

/**
 * The owner stamp persisted in the row's `spec` JSONB (T11): the attempt
 * token of the run that owns the sandbox, or the preview marker for a
 * deploy-to-inspect sandbox no run has adopted.
 */
export interface SandboxOwner {
  attemptId: string | null;
  preview: boolean;
}

/** What SandboxManager.ensureNodeSandbox returns. */
export interface SandboxBinding {
  sandboxId: string;
  containerName: string;
  baseUrl: string | null;
  /** true when an existing healthy sandbox was adopted instead of created */
  reused: boolean;
}

/** The allocated-limits subset of the row's persisted spec snapshot the UI's
 *  deployment card renders — parsed defensively from the JSONB `spec` column
 *  (`SandboxRow.spec`): each field null when the snapshot omits it (legacy
 *  rows), so the card can fall back to the node's configured facts. */
export interface SandboxSnapshotSpec {
  image: string | null;
  containerPort: number | null;
  cpus: number | null;
  memoryMb: number | null;
}

/** What the UI's sandbox reads return (SandboxManager.describeNode): the
 *  row's status + base URL and, while the container exists, its log tail.
 *  Null status = the node has no sandbox row at all; null logs for an active
 *  row = the container could not be read (e.g. a destroy won the race).
 *  `provisionStartedAt`/`readyAt`/`destroyedAt` are the row's lifecycle
 *  timing stamps (ISO 8601) — null on legacy rows or an absent row.
 *  `phase` is the provisioning step RUNNING RIGHT NOW (null once running /
 *  terminal); `phases` maps completed steps to their EventTiming.
 *  `containerName` is the row's docker handle; `spec` is the allocated
 *  limits snapshot (null with no row). */
export interface SandboxSnapshot {
  status: string | null;
  baseUrl: string | null;
  logs: string | null;
  provisionStartedAt: string | null;
  readyAt: string | null;
  destroyedAt: string | null;
  phase: string | null;
  phases: Record<string, { startedAt: string; finishedAt: string; durationMs: number | null }> | null;
  containerName: string | null;
  spec: SandboxSnapshotSpec | null;
  /** the provisioning failure's reason (the row's `error` note) — non-null
   *  only on a `failed` row; terminal rows' destroy reasons are not errors */
  error: string | null;
}
