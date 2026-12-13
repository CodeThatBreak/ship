import 'server-only';

import { spawn, type ChildProcess } from 'child_process';
import { buildAgentHostEnv } from '../../../../integrations/localAgent/host/agentHostEnv';
import { DEFAULT_SETUP_TIMEOUT_MS } from '../../../depPolicy/constants/index';
import { COMMAND_OUTPUT_TAIL_CHARS, RUN_COMMAND_KILL_GRACE_MS } from '../constants/index';

const killProcessGroup = (child: ChildProcess, signal: NodeJS.Signals): void => {
  const pid = child.pid;
  if (pid == null || process.platform === 'win32') {
    child.kill(signal);
    return;
  }
  try {
    process.kill(-pid, signal);
  } catch {
    child.kill(signal);
  }
};

/** Rolling last-N-chars capture — a chatty install must not buffer its full output. */
const appendTail = (captured: string, chunk: string): string =>
  (captured + chunk).slice(-COMMAND_OUTPUT_TAIL_CHARS);

/**
 * Run a shell command in the worktree (time-bounded; kills the process group).
 * On timeout/abort the group gets SIGTERM, then SIGKILL after `killGraceMs`;
 * the promise settles with that failure only once the child has closed.
 */
export const runCommand = async (
  command: string,
  cwd: string,
  timeoutMs?: number,
  signal?: AbortSignal,
  killGraceMs: number = RUN_COMMAND_KILL_GRACE_MS
): Promise<void> => {
  if (signal?.aborted) {
    throw new Error('worktree setup cancelled');
  }

  const timeout = timeoutMs ?? DEFAULT_SETUP_TIMEOUT_MS;

  await new Promise<void>((resolve, reject) => {
    const child = spawn(command, {
      cwd,
      shell: process.platform === 'win32' ? true : '/bin/bash',
      detached: process.platform !== 'win32',
      // scrubbed server env — `yarn install` must not see the web process's
      // NODE_ENV=production (it would skip devDependencies), and setup
      // commands must not inherit server secrets (the same policy the agent
      // host children run under). The cast: Next's augmentation requires
      // NODE_ENV on ProcessEnv — a key the scrub removes by design.
      env: buildAgentHostEnv(process.env) as NodeJS.ProcessEnv,
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    let stderr = '';
    let stdout = '';
    child.stderr?.on('data', (chunk: Buffer | string) => {
      stderr = appendTail(stderr, String(chunk));
    });
    child.stdout?.on('data', (chunk: Buffer | string) => {
      stdout = appendTail(stdout, String(chunk));
    });

    let settled = false;
    let pendingFailure: string | null = null;
    let killTimer: NodeJS.Timeout | undefined;

    const fail = (message: string) => {
      if (settled) return;
      settled = true;
      cleanup();
      const tail = (stderr || stdout).trim().slice(-500);
      reject(new Error(tail ? `${message}. ${tail}` : message));
    };

    // Timeout/abort: SIGTERM the group now, SIGKILL it after the grace
    // period if it traps/ignores SIGTERM. Settlement waits for `close`, so
    // a trapped child cannot outlive the rejection.
    const terminate = (message: string) => {
      if (settled || pendingFailure !== null) return;
      pendingFailure = message;
      killProcessGroup(child, 'SIGTERM');
      killTimer = setTimeout(() => killProcessGroup(child, 'SIGKILL'), killGraceMs);
    };

    const timer = setTimeout(() => terminate(`${command} timed out after ${timeout}ms`), timeout);

    const onAbort = () => terminate('worktree setup cancelled');
    signal?.addEventListener('abort', onAbort, { once: true });

    const cleanup = () => {
      clearTimeout(timer);
      if (killTimer !== undefined) clearTimeout(killTimer);
      signal?.removeEventListener('abort', onAbort);
    };

    child.on('error', err => {
      // Spawn failure: no graceful exit is coming — mop up and fail now.
      killProcessGroup(child, 'SIGKILL');
      fail(`${command} (${err.message})`);
    });
    child.on('close', code => {
      const failure = pendingFailure;
      if (failure !== null) {
        // The leader closed, but grandchildren may linger in its group.
        killProcessGroup(child, 'SIGKILL');
        fail(failure);
        return;
      }
      cleanup();
      if (settled) return;
      if (code === 0) {
        settled = true;
        resolve();
      } else {
        fail(`${command} exited with code ${code ?? 'unknown'}`);
      }
    });
  });
};
