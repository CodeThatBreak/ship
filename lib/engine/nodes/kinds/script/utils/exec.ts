import 'server-only';

import {
  SCRIPT_LOG_TAIL_LINE_MAX_CHARS,
  SCRIPT_LOG_TAIL_LINES,
  SCRIPT_PROCESS_MAX_BUFFER_BYTES,
} from '../constants/scriptLimits';
import { ScriptOutputTooLargeError } from '../../../../errors/scriptOutputTooLargeError';

export interface ExecResult {
  exitCode: number;
  stdout: string;
  stderr: string;
  durationMs?: number;
  timedOut: boolean;
}

/** One log line, capped (T28) — a chatty script's single huge line must not
 *  bloat the event/reply that carries it. */
const truncateLine = (line: string): string =>
  line.length > SCRIPT_LOG_TAIL_LINE_MAX_CHARS
    ? `${line.slice(0, SCRIPT_LOG_TAIL_LINE_MAX_CHARS)}… (truncated)`
    : line;

/** The LAST few lines — for stdout, where incidental logging piles up. */
export const firstLines = (text: string): string => {
  const t = (text ?? '').trim();
  return t ? t.split('\n').slice(-4).map(truncateLine).join('\n') : '';
};

/** The FIRST few lines — for stderr, where the actual diagnostic lives. */
export const headLines = (text: string): string => {
  const t = (text ?? '').trim();
  return t ? t.split('\n').slice(0, 8).map(truncateLine).join('\n') : '';
};

/** The trailing log lines for the event payload (T28): last N lines, each
 *  line capped — the tail is display-only, so truncation loses nothing. */
export const tailLines = (text: string, maxLines: number = SCRIPT_LOG_TAIL_LINES): string => {
  const t = (text ?? '').trim();
  return t ? t.split('\n').slice(-maxLines).map(truncateLine).join('\n') : '';
};

/** True when a THROWN execa failure is the maxBuffer overflow (get-stream's
 *  MaxBufferError — execa surfaces it by name; older shapes by message).
 *  Mirrors the sandbox docker CLI's check (T15). */
const isMaxBufferError = (error: unknown): boolean => {
  if (!(error instanceof Error)) return false;
  return error.name === 'MaxBufferError' || /maxbuffer|maximum.*buffer.*exceed/i.test(error.message);
};

// ── execa plumbing (dynamic import: execa is ESM-only) ───────────────────────

export const runProcess = async (
  bin: string,
  args: string[],
  opts: { input: string; timeoutMs: number; cwd: string; env: Record<string, string> }
): Promise<ExecResult> => {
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
        code?: string;
      }>;
    };
    const res = await execa(bin, args, {
      input: opts.input,
      timeout: opts.timeoutMs,
      cwd: opts.cwd,
      env: opts.env,
      extendEnv: false,
      killSignal: 'SIGKILL',
      // Explicit cap (T28) instead of execa's implicit 100 MB default — past
      // it execa reports `isMaxBuffer` (or throws MaxBufferError below) and
      // the run fails typed, never buffering unbounded output.
      maxBuffer: SCRIPT_PROCESS_MAX_BUFFER_BYTES,
      stripFinalNewline: false,
      reject: false,
      windowsHide: true,
    });
    if (res.isMaxBuffer === true) {
      throw new ScriptOutputTooLargeError(bin, SCRIPT_PROCESS_MAX_BUFFER_BYTES);
    }
    // This execa version RESOLVES a spawn failure (reject:false) with
    // `code: 'ENOENT'` instead of throwing — surface it as the launch
    // failure it is, not as a silent exit-1 with empty output.
    if (res.code === 'ENOENT') {
      throw new Error(`${bin} failed to launch. Ensure it is installed and on PATH (ENOENT: ${bin} not found)`);
    }
    return {
      exitCode: res.exitCode ?? (res.failed ? 1 : 0),
      stdout: String(res.stdout ?? ''),
      stderr: String(res.stderr ?? ''),
      durationMs: Date.now() - started,
      timedOut: Boolean(res.timedOut),
    };
  } catch (e: unknown) {
    if (e instanceof ScriptOutputTooLargeError) throw e;
    if (isMaxBufferError(e)) throw new ScriptOutputTooLargeError(bin, SCRIPT_PROCESS_MAX_BUFFER_BYTES);
    // thrown before execution (e.g. binary not found) — execa's promise API
    // with reject:false still throws in that case
    throw new Error(
      `${bin} failed to launch. Ensure it is installed and on PATH (${e instanceof Error ? e.message : String(e)})`
    );
  }
};
