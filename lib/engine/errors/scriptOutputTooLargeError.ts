import 'server-only';

/**
 * A script node's stdout/stderr blew past the explicit execa `maxBuffer` cap
 * (T28) — distinct from a launch failure so the node fails with the
 * "too much output" cause instead of "not installed".
 */
export class ScriptOutputTooLargeError extends Error {
  readonly bin: string;
  readonly capBytes: number;

  constructor(bin: string, capBytes: number) {
    super(`${bin} output exceeded the ${capBytes}-byte cap (maxBuffer). The script produced too much output to capture`);
    this.name = 'ScriptOutputTooLargeError';
    this.bin = bin;
    this.capBytes = capBytes;
  }
}
