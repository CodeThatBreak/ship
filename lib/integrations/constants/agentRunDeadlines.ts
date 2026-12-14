import 'server-only';

/**
 * Agent-run deadlines (T27) — the defaults behind the env knobs in
 * `lib/config.ts` (`AGENT_CLOUD_STREAM_IDLE_TIMEOUT_MS`, …). The node lease
 * heartbeat is deliberately NOT a deadline (it keeps long runs alive), so a
 * wedged run needs its own bound at the agent layer.
 *
 * Cloud streaming is idle-based, not a tight wall-clock: the idle timer
 * resets on every SDK message, so a long run that keeps producing events is
 * unaffected however long it takes in total. The wall-clock cap is the
 * backstop for a stream that trickles events forever without finishing
 * (the T20 lesson: an idle timeout alone cannot stop a slow-drip).
 */

/** Cloud stream: no SDK message for this long = stalled run. Generous —
 *  a legit cloud tool call (e.g. a long test suite) can be silent for many
 *  minutes; 30m matches the local run timeout default. */
export const DEFAULT_AGENT_CLOUD_STREAM_IDLE_TIMEOUT_MS = 30 * 60 * 1000;

/** Cloud stream: absolute per-run wall-clock cap, however many events
 *  arrive. 4h is far beyond a legitimate run; it exists only so a
 *  trickling-but-never-finishing stream still terminates. */
export const DEFAULT_AGENT_CLOUD_RUN_TIMEOUT_MS = 4 * 60 * 60 * 1000;

/** Probing a run (`getRun` / `inspectLocalRun` / re-attach): the SDK
 *  fetch plus `wait()` on an already-terminal run should settle promptly;
 *  60s is generous headroom for a slow API, not a run budget. */
export const DEFAULT_AGENT_CLOUD_PROBE_TIMEOUT_MS = 60 * 1000;

/** Local `started` handshake: fork (tsx boot) + `sdk.create` + first
 *  `send` should post `started` well within this; 2m is cold-start headroom. */
export const DEFAULT_AGENT_LOCAL_START_TIMEOUT_MS = 2 * 60 * 1000;
