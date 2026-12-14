import 'server-only';

/** Max sandboxes in provisioning+running at once, per server. V1 hard cap; a setting can replace it later. */
export const MAX_CONCURRENT_SANDBOXES = 3;
/** How often the health probe retries while the app boots. */
export const SANDBOX_HEALTH_POLL_MS = 2_000;
/** Min spacing between throttled `sandbox.health_probe_failed` events — per-probe
 *  rows at the 2s poll cadence would flood the feed's 500-row ring; one row per
 *  window keeps the "why isn't it passing" signal without the noise. */
export const SANDBOX_PROBE_EVENT_MIN_INTERVAL_MS = 15_000;
/** Default overall deadline for one sandbox run (config overrides). */
export const SANDBOX_TIMEOUT_MS_DEFAULT = 600_000;
/** Default time the app may take to become healthy (config overrides). */
export const SANDBOX_HEALTH_TIMEOUT_MS_DEFAULT = 120_000;
/** Explicit execa `maxBuffer` for every docker CLI invocation (T15) — replaces
 *  execa's implicit 100 MB default. Sized like the git executor's cap
 *  (`MAX_GIT_BUFFER`, 50 MiB): a cold image pull's progress stream is the
 *  largest legitimate output; anything past this is a chatty/hostile stream,
 *  mapped to SandboxError('output_too_large') instead of buffering unbounded. */
export const SANDBOX_DOCKER_OUTPUT_MAX_BYTES = 1024 * 1024 * 50;
/** Caps on agent-tool payload sizes. */
export const SANDBOX_EXEC_MAX_TIMEOUT_MS = 120_000;
export const SANDBOX_EXEC_OUTPUT_CAP = 20_000;
export const SANDBOX_LOGS_MAX_TAIL = 500;
export const SANDBOX_LOGS_DEFAULT_TAIL = 100;
export const SANDBOX_LOGS_CAP = 20_000;
export const SANDBOX_HTTP_MAX_TIMEOUT_MS = 30_000;
export const SANDBOX_HTTP_BODY_CAP = 50_000;
/** Container resource limits — protect the dev machine. */
export const SANDBOX_CPUS_DEFAULT = 2;
export const SANDBOX_MEMORY_MB_DEFAULT = 2048;
export const SANDBOX_PIDS_LIMIT = 512;
