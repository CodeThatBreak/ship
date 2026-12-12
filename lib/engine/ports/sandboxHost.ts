import 'server-only';

import type { ExecResult, SandboxHandle, SandboxProgress, SandboxSpec } from '../runtime/sandboxes/types/sandboxTypes';

/**
 * The sandbox provider port. Docker is today's only implementation; a remote
 * provider slots in here without touching the manager or the node kind.
 */
export interface SandboxHost {
  /** Create + start the container. Resolves once started (NOT healthy — the
   * manager polls health). Throws SandboxError('unavailable') when the docker
   * CLI is missing and SandboxError('create_failed') on a docker failure.
   * `progress` (optional) is called at each provisioning phase boundary
   * (pull → create); the manager turns the calls into the row's phase stamps
   * and the feed's step events. Implementations must await the hook. */
  create(spec: SandboxSpec, containerName: string, progress?: SandboxProgress): Promise<SandboxHandle>;
  status(containerName: string): Promise<'running' | 'exited' | 'missing'>;
  /** Run a command inside the container. Never receives a capability token. */
  exec(
    containerName: string,
    command: string[],
    opts?: { timeoutMs?: number; env?: Record<string, string> }
  ): Promise<ExecResult>;
  logs(containerName: string, tail: number): Promise<string>;
  restart(containerName: string): Promise<void>;
  /** Best-effort teardown: stop + rm + network rm. Never throws. */
  destroy(containerName: string): Promise<void>;
}

// The port's types live in the sandbox runtime's types module (the
// gitHost/agentPort precedent: types in a sibling `types/` module, re-exported
// by the port surface so consumers keep the port import path).
export type { ExecResult, SandboxBinding, SandboxHandle, SandboxSpec } from '../runtime/sandboxes/types/sandboxTypes';
