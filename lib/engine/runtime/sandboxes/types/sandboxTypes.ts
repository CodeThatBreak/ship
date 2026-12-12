import 'server-only';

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

export interface ExecResult {
  exitCode: number;
  stdout: string;
  stderr: string;
  timedOut: boolean;
  durationMs: number | null;
}

/** What SandboxManager.ensureNodeSandbox returns. */
export interface SandboxBinding {
  sandboxId: string;
  containerName: string;
  baseUrl: string | null;
  /** true when an existing healthy sandbox was adopted instead of created */
  reused: boolean;
}

/** What the UI's sandbox log-drawer read returns (SandboxManager.describeNode):
 *  the row's status + base URL and, while the container exists, its log tail.
 *  Null status = the node has no sandbox row at all; null logs for an active
 *  row = the container could not be read (e.g. a destroy won the race).
 *  `provisionStartedAt`/`readyAt`/`destroyedAt` are the row's lifecycle
 *  timing stamps (ISO 8601) — null on legacy rows or an absent row. */
export interface SandboxSnapshot {
  status: string | null;
  baseUrl: string | null;
  logs: string | null;
  provisionStartedAt: string | null;
  readyAt: string | null;
  destroyedAt: string | null;
}
