# T03: Job lease lifecycle (heartbeat, reclaim, fencing)

- Priority: P0
- Size: M
- Depends on: T04 (dedup keys are touched by the same code)
- Findings: LEASE-01, DF-01, TICK-11

## Context

Jobs are the durable journal for external side effects (webhook deliveries, MR creation, schedule fires, cancels). `JobQueue` claims a job with `FOR UPDATE SKIP LOCKED` and a 120 s lease (`JOB_LIMITS.LEASE_SECONDS`, `lib/engine/runtime/jobs/constants/jobVocabulary.ts:48`). `reclaimExpired` re-dispatches any claimed job whose lease lapsed. Handlers are not short: `mr_create` can run a commit-fix agent for minutes, and webhook routes dispatch inline from the web process while the worker sweeps.

## Problem

- The lease is never renewed or heartbeated, so `reclaimExpired` can dispatch a second copy of a job that is still running (`jobQueue.ts:113-134,172-193`).
- `complete`/`fail`/`requeue` are fenced only on `status = 'claimed'`, not on the lease attempt (`jobQueue.ts:214-220,248-257,314-323`): a stale copy can mark a running job `done`/`queued` and cause a third dispatch.
- Handlers run sequentially inside the poller tick with no per-job timeout (`jobQueue.ts:265-281`, `flowPoller.ts:153-157`); one hung handler delays every other poller duty and can outlive its own lease.

## Required change

1. Add a lease heartbeat for long handlers (extend `jobs.lease_until`, e.g. every lease/3, cleared on completion).
2. Add an attempt/lease token to the job row and require it on `complete`, `fail`, and `requeueWithBackoff`; a stale writer must get a no-op/lost result, not overwrite.
3. Only reclaim after a crash-detection grace that is longer than the max handler duration, or skip jobs whose lease is actively heartbeated.
4. Add a per-handler timeout (or dispatch claimed jobs to bounded background concurrency) so the sweep cannot block the tick indefinitely.

## Acceptance criteria

- [ ] A handler running longer than `LEASE_SECONDS` is not dispatched twice.
- [ ] A stale worker's `complete`/`fail` cannot change a job owned by a newer claim.
- [ ] A hung handler cannot stall the whole poller tick beyond its timeout.
- [ ] Job attempts still terminate after `MAX_ATTEMPTS` with the dedup key freed.

## Tests

- Extend `lib/engine/runtime/jobs/jobQueue.test.ts`: reclaim with renewed lease, stale completion rejected, timeout path.
- Add a handler-level test with a fake long-running handler.

## Notes

- Keep DB-time comparisons (`now()`) for lease arithmetic; do not use app-server time.
- Coordinate with T04: dedup-key clearing happens on the same terminal paths.
