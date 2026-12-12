import 'server-only';

import { SandboxError } from '../../../errors/sandboxError';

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

/** Run one docker CLI invocation — the ONLY place that shells out to docker.
 *  Pure exec: no argument building here, callers own the argv. A non-zero
 *  exit does NOT throw (callers decide); only a launch failure throws, as
 *  SandboxError('unavailable'). Mirrors the script kind's runProcess helper. */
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
      ) => Promise<{ exitCode: number | null; stdout: string; stderr: string; timedOut: boolean; failed: boolean }>;
    };
    const res = await execa('docker', args, {
      timeout: opts.timeoutMs,
      killSignal: 'SIGKILL',
      stripFinalNewline: false,
      reject: false,
      windowsHide: true,
    });
    return {
      exitCode: res.exitCode ?? (res.failed ? 1 : 0),
      stdout: trimTrailingNewlines(String(res.stdout ?? '')),
      stderr: trimTrailingNewlines(String(res.stderr ?? '')),
      durationMs: Date.now() - started,
      timedOut: Boolean(res.timedOut),
    };
  } catch (e: unknown) {
    if (isBinaryMissing(e)) {
      throw new SandboxError('unavailable', 'docker CLI not found. Install Docker to run sandbox nodes');
    }
    throw new SandboxError(
      'unavailable',
      `docker failed to launch. Ensure it is installed and on PATH (${e instanceof Error ? e.message : String(e)})`
    );
  }
};
