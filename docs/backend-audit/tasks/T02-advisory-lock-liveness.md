# T02: Advisory lock liveness and shutdown ordering

- Priority: P0
- Size: S
- Depends on: none
- Findings: TR-03, LOCK-04

## Context

`ProcessLock` (`lib/engine/runtime/locks/processLock.ts`) holds a Postgres session advisory lock on a dedicated `pg.Client`. The worker only performs time-driven work (poller, reconciler, job sweeps) while it believes it holds the lock (`lib/engine/runtime/flowPoller.ts:128-141`). The lock is what keeps exactly one writer in the system.

## Problem

- `held` is computed as `client !== null` (`processLock.ts:30`). A lost connection (server-side session termination, half-open TCP, a clean `end`) is never detected: there is no `error`/`end` handler, no keepalive or ping, and no re-acquire path. The worker keeps ticking while another worker can acquire the same advisory lock.
- A clean disconnect emits `end`, not a throwing `error`, so even a future error handler is not enough on its own.
- On SIGTERM, `worker/main.ts:59-93` releases the lock before the poller is stopped or an in-flight tick is drained; `FlowPoller` has no `stop()`.

## Required change

1. Attach `error` and `end` handlers to the lock client that clear `client`/`heldSince`, stop the poller, and log loudly.
2. Periodically verify the lock is still held (e.g. a cheap `SELECT` on the same connection, or re-check `pg_locks`) before starting each tick.
3. Add `FlowPoller.stop()` that prevents new ticks and awaits the in-flight tick; call it before `lock.release()` in the shutdown path.
4. Keep `tryAcquire` non-blocking (`pg_try_advisory_lock`).

## Acceptance criteria

- [ ] Killing the lock connection causes the worker to stop time-driven work (or re-acquire) instead of ticking blindly.
- [ ] SIGTERM drains the in-flight tick before releasing the lock.
- [ ] No blocking lock call is introduced.

## Tests

- Extend `lib/engine/runtime/locks/processLock.test.ts` (or add one) for connection loss clearing `held`.
- Add a poller shutdown test if the poller has a test harness.
- `npx vitest run lib/engine/runtime/locks lib/engine/runtime/flowPoller`

## Notes

- This is a correctness issue only when two workers ever run; the health route (`lib/engine/runtime/locks/utils/writerLockStatus.ts`) should also match the full advisory-lock triple and `granted = true` so ops can see the truth.
