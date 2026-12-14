import 'server-only';

import { SandboxError } from '../../../errors/sandboxError';
import { SANDBOX_DOCKER_OUTPUT_MAX_BYTES } from '../constants/sandboxLimits';

/** Strip trailing newlines — CLI output arrives newline-terminated. */
const trimTrailingNewlines = (text: string): string => text.replace(/[\r\n]+$/, '');

/** True when an execa launch failure is the missing-binary case (spawn ENOENT /
 *  commandNotFound) — the only failure mapped to SandboxError('unavailable'). */
const isBinaryMissing = (error: unknown): boolean => {
  if (error !== null && typeof error === 'object' && 'code' in error && (error as { code: unknown }).code === 'ENOENT') {
    return true;
  }
  return error instanceof Error && /enoent|command not found/i.test(error.message);
};

/** True when a THROWN execa failure is the maxBuffer overflow (get-stream's
 *  MaxBufferError — execa surfaces it by name; older shapes by message). The
 *  resolved-result shape (`isMaxBuffer: true`) is checked at the call site. */
const isMaxBufferError = (error: unknown): boolean => {
  if (!(error instanceof Error)) return false;
  return error.name === 'MaxBufferError' || /maxbuffer|maximum.*buffer.*exceed/i.test(error.message);
};

/** Run one docker CLI invocation — the ONLY place that shells out to docker.
 *  Pure exec: no argument building here, callers own the argv. A non-zero
 *  exit does NOT throw (callers decide); only a launch failure throws, as
 *  SandboxError('unavailable'). Mirrors the script kind's runProcess helper.
 *
 *  Output cap (T15): execa gets an explicit `maxBuffer`
 *  (SANDBOX_DOCKER_OUTPUT_MAX_BYTES) — past it execa reports `isMaxBuffer`
 *  (resolved result) or throws MaxBufferError, and BOTH map to the distinct
 *  typed SandboxError('output_too_large'), never 'unavailable'.
 *
 *  Timeout caveat (T15): execa's timeout SIGKILLs only the docker CLI client.
 *  For `docker exec` there is no process-group kill — the in-container
 *  process may keep running after the CLI dies. This layer cannot reap it;
 *  it surfaces `timedOut: true` on the result and callers own the lifecycle:
 *  the verify node destroys the sandbox at every terminal
 *  (verifyNode.ts's finally) and restarts the container between fix attempts
 *  (which terminates exec sessions) — a timed-out container is never reused
 *  as-is past those points. */
export const runDocker = async (
  args: string[],
  opts: { timeoutMs: number }
): Promise<{ exitCode: number; stdout: string; stderr: string; timedOut: boolean; durationMs: number | null }> => {
  const started = Date.now();
  try {
    const { execa } = (await import('execa')) as unknown as {
      execa: (
        file: string,
        args: string[],
        o: Record<string, unknown>
      ) => Promise<{
        exitCode: number | null;
        stdout: string;
        stderr: string;
        timedOut: boolean;
        failed: boolean;
        isMaxBuffer?: boolean;
      }>;
    };
    const res = await execa('docker', args, {
      timeout: opts.timeoutMs,
      killSignal: 'SIGKILL',
      maxBuffer: SANDBOX_DOCKER_OUTPUT_MAX_BYTES,
      stripFinalNewline: false,
      reject: false,
      windowsHide: true,
    });
    if (res.isMaxBuffer === true) {
      throw new SandboxError(
        'output_too_large',
        `docker output exceeded the ${SANDBOX_DOCKER_OUTPUT_MAX_BYTES}-byte cap (maxBuffer). The command produced too much output to capture`
      );
    }
    return {
      exitCode: res.exitCode ?? (res.failed ? 1 : 0),
      stdout: trimTrailingNewlines(String(res.stdout ?? '')),
      stderr: trimTrailingNewlines(String(res.stderr ?? '')),
      durationMs: Date.now() - started,
      timedOut: Boolean(res.timedOut),
    };
  } catch (e: unknown) {
    if (e instanceof SandboxError) throw e;
    if (isMaxBufferError(e)) {
      throw new SandboxError(
        'output_too_large',
        `docker output exceeded the ${SANDBOX_DOCKER_OUTPUT_MAX_BYTES}-byte cap (maxBuffer). The command produced too much output to capture`
      );
    }
    if (isBinaryMissing(e)) {
      throw new SandboxError('unavailable', 'docker CLI not found. Install Docker to run sandbox nodes');
    }
    throw new SandboxError(
      'unavailable',
      `docker failed to launch. Ensure it is installed and on PATH (${e instanceof Error ? e.message : String(e)})`
    );
  }
};
