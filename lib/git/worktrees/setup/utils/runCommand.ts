import 'server-only';

import { spawn, type ChildProcess } from 'child_process';
import { buildAgentHostEnv } from '../../../../integrations/localAgent/host/agentHostEnv';
import { DEFAULT_SETUP_TIMEOUT_MS } from '../../../depPolicy/constants/index';
import { COMMAND_OUTPUT_TAIL_CHARS } from '../constants/index';

const killProcessGroup = (child: ChildProcess): void => {
  const pid = child.pid;
  if (pid == null) {
    child.kill('SIGTERM');
    return;
  }
  if (process.platform === 'win32') {
    child.kill('SIGTERM');
    return;
  }
  try {
    process.kill(-pid, 'SIGTERM');
  } catch {
    child.kill('SIGTERM');
  }
};

/** Rolling last-N-chars capture — a chatty install must not buffer its full output. */
const appendTail = (captured: string, chunk: string): string =>
  (captured + chunk).slice(-COMMAND_OUTPUT_TAIL_CHARS);

/** Run a shell command in the worktree (time-bounded; kills the process group). */
export const runCommand = async (
  command: string,
  cwd: string,
  timeoutMs?: number,
  signal?: AbortSignal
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

    const fail = (message: string) => {
      cleanup();
      const tail = (stderr || stdout).trim().slice(-500);
      reject(new Error(tail ? `${message}. ${tail}` : message));
    };

    const timer = setTimeout(() => {
      killProcessGroup(child);
      fail(`${command} timed out after ${timeout}ms`);
    }, timeout);

    const onAbort = () => {
      killProcessGroup(child);
      fail('worktree setup cancelled');
    };
    signal?.addEventListener('abort', onAbort, { once: true });

    const cleanup = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
    };

    child.on('error', err => fail(`${command} (${err.message})`));
    child.on('close', code => {
      cleanup();
      if (code === 0) resolve();
      else fail(`${command} exited with code ${code ?? 'unknown'}`);
    });
  });
};
