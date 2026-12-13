# T01: Contain worker crashes from unhandled promise rejections

- Priority: P0
- Size: S-M
- Depends on: none
- Findings: TR-11, BG-06, HEARTBEAT-05, V4, R1, R2, R14, POLLER-02, DF-20, TR-16

## Context

The worker (`worker/main.ts`, started with `npm run worker`) is the single writer of engine state. Under Node 22 an unhandled promise rejection terminates the process by default, taking down every in-flight stage with it. There are several fire-and-forget paths that do DB work inside an async IIFE or interval without a terminal `catch`, so a single transient DB error can kill the worker. No global `unhandledRejection` handler exists today.

## Problem (verified in the audit)

- `lib/engine/runtime/flowPoller.ts:110-122` - `runTick` has `try/finally` but no `catch`; the two `flow.findMany` reads after the per-phase guards reject a promise created by `setTimeout(() => void this.runTick(...))`.
- `worker/main.ts` - no `unhandledRejection`/`uncaughtException` handling; `void main()` at the bottom has the same exposure.
- `lib/engine/runtime/bgRunner.ts:27-52` - the voided async IIFE's own `catch`/`finally` await `events.error`, `failFromRunning`, `nodeStore.idOf`, `touch`; a failure there rejects.
- `lib/engine/runtime/reconcile/recoveryDriver.ts:208-233` - same pattern in the re-attach IIFE (catch awaits `failOrphanedNode`).
- `lib/engine/runtime/sandboxes/utils/withHeartbeat.ts:14` - `setInterval(() => void support.heartbeatLeases(...))` drops the rejection.
- `lib/engine/harness/streamBuffer.ts:75` - `void db.emitEvent(...)`; buffer is cleared before the write succeeds.
- `lib/engine/harness/agentRunner/agentRunner.ts:181-206` - `onStatus`/`emitTool` are async but their callback types return `void`, so `dispatchSdkMessage`/`ToolPairer` drop the promises.
- `lib/integrations/localAgent/agent.ts:241-245` - timeout path does `void this.cancelRun(runId)`; `cancelRun` can throw when the IPC channel is closed.

## Required change

1. Wrap the whole `runTick` body in `try/catch`; log with phase context and let the next tick proceed. Never let `runTick` reject.
2. In `worker/main.ts`, install `process.on('unhandledRejection')` and `process.on('uncaughtException')` handlers that log and keep the worker alive for rejections (exit only for unrecoverable state, after stopping the poller). Catch `main()`.
3. Make every background IIFE non-rejecting: wrap the `catch`/`finally` bodies of `BgRunner` and `RecoveryDriver` in their own `try/catch` (or attach a final `.catch`).
4. Add `.catch` to the heartbeat interval in `withHeartbeat`; skip a beat while the previous one is in flight.
5. In `streamBuffer.flush`, await or `.catch` the emit, and only clear the buffer after the write succeeds.
6. Make `ToolPairer`/`AgentStreamCallbacks` emissions explicitly supervised (`void emit(...).catch(log)`) or type the callbacks as `Promise<void>` and await them.
7. `this.cancelRun(runId).catch(...)` in the local agent timeout path.

## Acceptance criteria

- [ ] A rejecting DB call inside a poller tick is logged and the following tick still runs.
- [ ] `BgRunner`/`RecoveryDriver` background tasks can never produce an unhandled rejection.
- [ ] A failing heartbeat logs and does not crash the process.
- [ ] Streamed assistant text is not dropped when the event write fails.
- [ ] `worker/main.ts` survives a simulated rejection and logs it.

## Tests

- Unit test `runTick` with a mocked store that rejects (assert it resolves).
- Unit test `streamBuffer.flush` with a rejecting `emitEvent` (assert text is retained or retried, no rejection).
- Extend `withHeartbeat` tests (or add one) with a rejecting heartbeat.
- `npx vitest run lib/engine/runtime lib/engine/harness`

## Notes

- Do not silently swallow: log with flow/node/job ids so the failure is diagnosable.
- Keep the process-exit policy explicit: rejections are logged and survived; an uncaught exception may still exit after stopping the poller.
