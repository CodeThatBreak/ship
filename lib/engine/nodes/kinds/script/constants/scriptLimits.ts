/**
 * Script-node output/timeout caps (T28) — the script kind's discipline,
 * mirroring the http node's 20 000-char payload digest cap and the sandbox
 * docker CLI's explicit execa `maxBuffer` (T15), sized for a local script:
 *
 *  - stdout/stderr are NOT an output channel here (only `$DEVFLOW_OUTPUT`
 *    is), so the process buffers get a tight explicit cap instead of
 *    execa's implicit 100 MB default — past it the run fails typed.
 *  - the log-event tails are display-only: each line is truncated.
 *  - the `$DEVFLOW_OUTPUT` file is parsed JSON: truncating it would corrupt
 *    the artifact, so past the cap the run fails typed (loud) instead.
 *  - the artifact `content`/`reply` are display copies of the parsed output
 *    (the published `output` object stays authoritative): capped via the
 *    shared payload-digest cap with an explicit truncation marker.
 */
import 'server-only';

/** Fallback run timeout when `timeout_ms` is 0/unset (ScriptDefSchema's default). */
export const SCRIPT_DEFAULT_TIMEOUT_MS = 120_000;
/** Explicit execa `maxBuffer` per stream (stdout and stderr) for script runs. */
export const SCRIPT_PROCESS_MAX_BUFFER_BYTES = 1024 * 1024;
/** Per-line cap for the log-event stdout/stderr tails. */
export const SCRIPT_LOG_TAIL_LINE_MAX_CHARS = 2_000;
/** How many trailing lines the log event keeps per stream. */
export const SCRIPT_LOG_TAIL_LINES = 20;
/** Hard cap on the raw `$DEVFLOW_OUTPUT` file (parsed JSON — never truncated). */
export const SCRIPT_OUTPUT_MAX_BYTES = 1024 * 1024;
