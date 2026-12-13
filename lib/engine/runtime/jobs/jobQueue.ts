import 'server-only';

import { Prisma } from '@prisma/client';
import type { Database, QueryExecutor } from '../../../db/database';
import { db } from '../../../db/app';
import { EVENT_KIND } from '../../constants/vocabulary';
import { JOB_LIMITS, JOB_STATUS, type JobKind } from './constants/jobVocabulary';
import type {
  DispatchInlineInput,
  DispatchInlineVerdict,
  JobHandlers,
  JobRecord,
  LeaseHeartbeatOptions,
  SweepOptions,
} from './types/job';
import { JobHandlerTimeoutError } from './jobHandlerTimeoutError';
import { moduleLogger } from '../../../logging/logger';

const logger = moduleLogger('job-queue');

/**
 * JobQueue — durable, claimable background work (Invariant 7,
 * target-architecture §3/§8). External-I/O sequences are journaled through
 * the `jobs` table: enqueue write-ahead (dedup key), claim atomically
 * (`UPDATE … WHERE status='queued' … FOR UPDATE SKIP LOCKED` + lease +
 * attempt bump), do the work, mark done — or fail with backoff until the
 * attempt cap lands the job `failed` with a typed event. A crash between
 * dispatch and done leaves a `claimed` job whose lease expiry makes it
 * reclaimable; the resume claim itself dedups the side effect.
 *
 * Clock rule: lease writes and sweeps compare on DB-server time (`now()`),
 * never app-server `Date.now()` (step 03 risk: clock skew).
 *
 * Raw-SQL containment list (docs/orm-migration/09-jobs-isolate-raw.md): the
 * atomic claims, the backoff requeue, the lease heartbeat, and the
 * lease-expiry sweeps keep raw SQL on purpose — `FOR UPDATE SKIP LOCKED`,
 * `make_interval` interval arithmetic, and lease comparisons against
 * DB-server time have no Prisma equivalent. This file is on the containment
 * list the Task 12 lint rule allowlists; raw SQL may not appear outside the
 * named methods below.
 *
 * Lease lifecycle (T03): every claim bumps `attempts` in the claim
 * statement, so the claimed row's `attempts` value IS the lease token —
 * `complete`/`fail`/heartbeat/fencing all require it, and a stale holder
 * whose lease was reclaimed (attempts bumped again) loses every write.
 * Dispatch wrappers heartbeat `lease_until` every LEASE_SECONDS/3, so a
 * handler running longer than the lease is never reclaimed while alive;
 * reclaim only fires once the lease lapses unheartbeated (crash).
 *
 * Must never: dispatch inside the claim UPDATE (claim and dispatch stay
 * separate so a handler crash cannot lose the claim), write `nodes`/`runs`
 * state (that is the authority's and the stores' job), or retry a job past
 * {@link JOB_LIMITS.MAX_ATTEMPTS} silently.
 */
export class JobQueue {
  /** Upper bound on jobs processed per sweep — one tick never loops forever. */
  private static readonly SWEEP_MAX = 50;

  constructor(private readonly database: Database = db) {}

  /**
   * Write-ahead insert. A non-null `dedupKey` that already exists is a no-op
   * (returns `deduplicated: true`) — the existing row keeps ownership of the
   * side effect; retried deliveries and re-swept schedule fires land here.
   */
  async enqueue(
    input: {
      kind: JobKind;
      flowId?: string | null;
      payload?: unknown;
      dedupKey?: string | null;
      runAt?: Date;
    },
    /** Join the insert into a caller transaction (T06: the MR persist
     *  transaction enqueues the build's edge-advance intent in the same
     *  commit, so a crash cannot split "MR persisted" from "advance
     *  journaled"). */
    tx?: QueryExecutor
  ): Promise<{ id: string; deduplicated: boolean }> {
    const client: QueryExecutor = tx ?? this.database.prisma;
    const id = this.database.uid('job_');
    const created = await client.job.createMany({
      data: [
        {
          id,
          kind: input.kind,
          flowId: input.flowId ?? null,
          payload: input.payload === undefined ? Prisma.DbNull : (input.payload as Prisma.InputJsonValue),
          status: JOB_STATUS.QUEUED,
          dedupKey: input.dedupKey ?? null,
          runAt: input.runAt ?? new Date(),
        },
      ],
      skipDuplicates: true,
    });
    return { id, deduplicated: created.count === 0 };
  }

  /**
   * The live job row holding a dedup key (T06): `enqueue` reports only
   * `deduplicated: true` on a collision — its generated id names no row —
   * so a caller joining an existing intent (the edge-advance journal)
   * resolves the owner row here and claims THAT. Null when no live intent
   * holds the key (completed/failed rows freed it).
   */
  async findIdByDedupKey(dedupKey: string): Promise<string | null> {
    const row = await this.database.prisma.job.findFirst({
      where: { dedupKey },
      select: { id: true },
    });
    return row?.id ?? null;
  }

  /**
   * Claim one journaled intent and run its dispatch under the claim (T06):
   * the inline half of the write-ahead pattern (`enqueue` → this). Returns
   * `false` when another holder owns the intent (the worker sweep claimed
   * it first — the caller defers to that dispatch). On success the job is
   * completed (fencing + dedup-key free in the same statement); on failure
   * the job is failed through the fenced path (requeue with backoff until
   * the attempt cap terminal-fails it loudly) and the error rethrows so
   * the caller's own failure handling still sees it.
   */
  async runClaimed(jobId: string, work: () => Promise<void>): Promise<boolean> {
    const job = await this.claimById(jobId);
    if (!job) return false;
    try {
      await work();
    } catch (e: unknown) {
      await this.fail(jobId, e instanceof Error ? e.message : String(e), job.attempts);
      throw e;
    }
    await this.complete(jobId, job.attempts);
    return true;
  }

  /**
   * The inline dispatch envelope (T35): enqueue write-ahead with a dedup key
   * → claim the row → run `handler` under a lease heartbeat → complete,
   * or fail through the fenced path (requeue with backoff until the attempt
   * cap terminal-fails it loudly). This is the ONE implementation of the
   * sequence the webhook routes, the cancel/finish journals, and the two
   * MR-create doors used to copy inline; callers keep only their own
   * pre/post semantics (payloads, verdict mapping, follow-ons).
   *
   * Verdicts: `dispatched` (the handler ran under this claim; `result` is
   * its return), `deduplicated` (a live intent owns the side effect — the
   * enqueue deduped, no revive target exists, or the claim was lost to the
   * sweep/a concurrent dispatch), and `failed` (the handler threw; `fail()`
   * already recorded the outcome, and `error` is the original throw for
   * callers that rethrow). With `onFailure: 'leaveClaimed'` a handler throw
   * rethrows instead of returning `failed` and the job stays claimed for
   * lease-expiry reclaim (see {@link DispatchInlineInput}).
   */
  async dispatchInline<T>(input: DispatchInlineInput<T>): Promise<DispatchInlineVerdict<T>> {
    const { id: jobId, deduplicated } = await this.enqueue({
      kind: input.kind,
      flowId: input.flowId ?? null,
      payload: input.payload,
      dedupKey: input.dedupKey ?? null,
    });
    let dispatchId = jobId;
    if (deduplicated) {
      if (!input.reviveDeduped || !input.dedupKey) return { outcome: 'deduplicated', jobId: null };
      const revived = await this.reviveForRetry(input.dedupKey, input.kind);
      if (!revived) return { outcome: 'deduplicated', jobId: null };
      dispatchId = revived;
    }
    const job = await this.claimById(dispatchId);
    if (!job) return { outcome: 'deduplicated', jobId: dispatchId };
    try {
      const result = await this.runWithLeaseHeartbeat(job, () => input.handler(job));
      if ((input.completion ?? 'envelope') === 'envelope') {
        await this.complete(dispatchId, job.attempts);
      }
      return { outcome: 'dispatched', jobId: dispatchId, result };
    } catch (e: unknown) {
      if ((input.onFailure ?? 'fail') === 'leaveClaimed') throw e;
      const delivery = await this.fail(dispatchId, e instanceof Error ? e.message : String(e), job.attempts);
      return { outcome: 'failed', jobId: dispatchId, delivery, error: e };
    }
  }

  /**
   * Re-arm a DEDUPED job for an immediate in-request retry. A failed push
   * requeues its `mr_create` job with backoff while KEEPING the dedup key, so a
   * second "Open PR" click would otherwise be deduplicated into a silent
   * no-op. This makes that still-queued job due now so the caller can re-claim
   * and dispatch it synchronously — the SAME job row, not a second intent. The
   * sweep may win the race; `claimById` then returns null and the caller defers
   * to it. A job with a LIVE claim (a worker is actively dispatching) is not
   * queued and is left alone — a genuine concurrent intent wins.
   *
   * Returns the re-armed job's id, or null when no retryable intent exists.
   */
  async reviveForRetry(dedupKey: string, kind: JobKind): Promise<string | null> {
    const job = await this.database.prisma.job.findFirst({
      where: { dedupKey, kind, status: JOB_STATUS.QUEUED },
      orderBy: { createdAt: 'desc' },
      select: { id: true },
    });
    if (!job) return null;
    // `runAt` is a "due now" stamp, like enqueue()'s default — not a lease or
    // sweep comparison, so app time is fine (the clock rule governs those).
    // The dedup key stays put: no second job can be created while this one is live.
    await this.database.prisma.job.update({
      where: { id: job.id },
      data: { runAt: new Date(), leaseUntil: null },
    });
    return job.id;
  }

  /**
   * Atomically claim the oldest due queued job of `kinds`. One conditional
   * UPDATE fenced by the claim subselect (`FOR UPDATE SKIP LOCKED` — correct
   * under concurrent claimers: the loser simply finds nothing) that stamps
   * the lease and bumps `attempts` in the same statement. Null when nothing
   * is due.
   *
   * Contained raw (target-architecture §8, Invariant 7): the claim subselect
   * (`FOR UPDATE SKIP LOCKED`) and the same-statement lease stamp
   * (`make_interval`) are the atomic-claim correctness primitive — no Prisma
   * equivalent.
   */
  async claimNext(kinds: readonly JobKind[]): Promise<JobRecord | null> {
    if (kinds.length === 0) return null;
    const marks = kinds.map((_, i) => `$${i + 2}`).join(', ');
    return (
      (
        await this.database.prisma.$queryRawUnsafe<JobRecord[]>(
          `UPDATE jobs SET status=$1, lease_until = now() + make_interval(secs => $${kinds.length + 2}),
          attempts = attempts + 1, updated_at = now()
       WHERE id = (
         SELECT id FROM jobs WHERE status='${JOB_STATUS.QUEUED}' AND run_at <= now()
           AND kind IN (${marks})
         ORDER BY run_at LIMIT 1 FOR UPDATE SKIP LOCKED
       )
       RETURNING id, kind, flow_id AS "flowId", payload, status, lease_until AS "leaseUntil", attempts,
          dedup_key AS "dedupKey", run_at AS "runAt"`,
          JOB_STATUS.CLAIMED,
          ...kinds,
          JOB_LIMITS.LEASE_SECONDS
        )
      )[0] ?? null
    );
  }

  /**
   * Atomically claim one specific queued job (the webhook routes' synchronous
   * in-request dispatch): the write-ahead insert is deduped, then THIS claim
   * decides who dispatches — a concurrent worker sweep that got there first
   * makes this return null and the route answers `dedup`.
   *
   * Contained raw (target-architecture §8, Invariant 7): the status-fenced
   * claim UPDATE — the fence (`status='queued'`) is what loses the race
   * against a concurrent sweep.
   */
  async claimById(jobId: string): Promise<JobRecord | null> {
    return (
      (
        await this.database.prisma.$queryRawUnsafe<JobRecord[]>(
          `UPDATE jobs SET status=$1, lease_until = now() + make_interval(secs => $2),
          attempts = attempts + 1, updated_at = now()
       WHERE id=$3 AND status='${JOB_STATUS.QUEUED}'
       RETURNING id, kind, flow_id AS "flowId", payload, status, lease_until AS "leaseUntil", attempts,
          dedup_key AS "dedupKey", run_at AS "runAt"`,
          JOB_STATUS.CLAIMED,
          JOB_LIMITS.LEASE_SECONDS,
          jobId
        )
      )[0] ?? null
    );
  }

  /**
   * Reclaim a job whose claim lease lapsed — the crash window between
   * dispatch and done. Bounded by the attempt cap; a job that exhausted its
   * budget mid-crash is failed loudly by {@link failExhausted}.
   *
   * Contained raw (target-architecture §8, Invariant 7): the crash-recovery
   * re-claim — `FOR UPDATE SKIP LOCKED` over expired leases compared on
   * DB-server time.
   */
  async reclaimExpired(kinds: readonly JobKind[]): Promise<JobRecord | null> {
    if (kinds.length === 0) return null;
    const marks = kinds.map((_, i) => `$${i + 1}`).join(', ');
    return (
      (
        await this.database.prisma.$queryRawUnsafe<JobRecord[]>(
          `UPDATE jobs SET lease_until = now() + make_interval(secs => $${kinds.length + 2}),
          attempts = attempts + 1, updated_at = now()
       WHERE id = (
         SELECT id FROM jobs WHERE status='${JOB_STATUS.CLAIMED}' AND lease_until < now()
           AND kind IN (${marks}) AND attempts < $${kinds.length + 1}
         ORDER BY lease_until LIMIT 1 FOR UPDATE SKIP LOCKED
       )
       RETURNING id, kind, flow_id AS "flowId", payload, status, lease_until AS "leaseUntil", attempts,
          dedup_key AS "dedupKey", run_at AS "runAt"`,
          ...kinds,
          JOB_LIMITS.MAX_ATTEMPTS,
          JOB_LIMITS.LEASE_SECONDS
        )
      )[0] ?? null
    );
  }

  /** Mark a dispatched job done, fenced on the claim's attempt token
   *  (`claimAttempt` = the `attempts` value the claim returned). A stale
   *  holder whose lease was reclaimed gets `false` and changes nothing.
   *  Pass `tx` to join the completion into a caller transaction (the
   *  schedule fire advances its template in the same tx — a crash can no
   *  longer drop a fire).
   *
   *  Completion frees the dedup key in the SAME statement (T04): a later
   *  intent for the same target can enqueue — cancel-after-retry,
   *  re-approve after a failed MR creation — and no crash window exists
   *  between "done" and "key freed" for a terminal row to hold its key
   *  forever (the sweep only re-claims queued/claimed rows). The fence
   *  keeps a stale holder's `complete` from freeing a newer claim's key:
   *  it changes nothing. Dedup for genuinely LIVE intents is untouched —
   *  the key lives until this terminal write lands. */
  async complete(jobId: string, claimAttempt: number, tx?: QueryExecutor): Promise<boolean> {
    const client: QueryExecutor = tx ?? this.database.prisma;
    const result = await client.job.updateMany({
      where: { id: jobId, status: JOB_STATUS.CLAIMED, attempts: claimAttempt },
      data: { status: JOB_STATUS.DONE, leaseUntil: null, dedupKey: null },
    });
    return result.count > 0;
  }

  /**
   * Fail a claimed job, fenced on the claim's attempt token: requeue with
   * exponential backoff until the attempt cap, then `failed` + a typed
   * `error` event on the job's flow (console when the job carries no flow —
   * nothing else exists to attach it to). A stale holder gets `'lost'` and
   * changes nothing (no requeue, no terminal write, no event).
   */
  async fail(jobId: string, error: string, claimAttempt: number): Promise<'requeued' | 'failed' | 'lost'> {
    const job = await this.database.prisma.job.findUnique({
      where: { id: jobId },
      select: { attempts: true, kind: true, flowId: true, status: true },
    });
    if (!job || job.status !== JOB_STATUS.CLAIMED || job.attempts !== claimAttempt) return 'lost';
    if (job.attempts < JOB_LIMITS.MAX_ATTEMPTS) {
      // backoff: base * 2^(attempts-1) — attempt 1 waits one base interval
      const backoffSeconds = JOB_LIMITS.BACKOFF_BASE_SECONDS * 2 ** (job.attempts - 1);
      const requeued = await this.requeueWithBackoff(jobId, backoffSeconds, claimAttempt);
      return requeued ? 'requeued' : 'lost';
    }
    const finished = await this.finishFailed(jobId, job.kind, job.flowId, error, claimAttempt);
    return finished ? 'failed' : 'lost';
  }

  /**
   * Extend a live claim's lease (DB-server time), fenced on the claim's
   * attempt token. Returns false when the claim was reclaimed/terminal —
   * the caller has lost ownership and must stop heartbeating.
   *
   * Contained raw (target-architecture §8, Invariant 7): the lease extension
   * stamps `lease_until = now() + make_interval(secs => $n)` — interval
   * arithmetic on DB-server time; Prisma has no equivalent.
   */
  async heartbeatLease(jobId: string, claimAttempt: number): Promise<boolean> {
    const extended = await this.database.prisma.$executeRawUnsafe(
      `UPDATE jobs SET lease_until = now() + make_interval(secs => $1), updated_at = now()
       WHERE id=$2 AND status='${JOB_STATUS.CLAIMED}' AND attempts=$3`,
      JOB_LIMITS.LEASE_SECONDS,
      jobId,
      claimAttempt
    );
    return extended > 0;
  }

  /**
   * Run dispatch work under a lease heartbeat: `lease_until` is re-extended
   * every `heartbeatMs` (default LEASE_SECONDS/3) fenced on the claim token,
   * so a handler running longer than the lease is never reclaimed while
   * alive. With `timeoutMs`, work exceeding the budget rejects with
   * {@link JobHandlerTimeoutError} (the work itself is abandoned, not
   * cancelled — its late job writes lose the fence). Heartbeat failures are
   * logged, never thrown into the work.
   */
  async runWithLeaseHeartbeat<T>(job: JobRecord, work: () => Promise<T>, opts?: LeaseHeartbeatOptions): Promise<T> {
    const heartbeatMs = opts?.heartbeatMs ?? JOB_LIMITS.LEASE_HEARTBEAT_MS;
    const heartbeat = setInterval(() => {
      void this.heartbeatLease(job.id, job.attempts).catch((e: unknown) => {
        logger.warn({ err: e, jobId: job.id }, 'job lease heartbeat failed');
      });
    }, heartbeatMs);
    heartbeat.unref?.();
    try {
      const workPromise = work();
      if (opts?.timeoutMs === undefined) return await workPromise;
      return await JobQueue.withHandlerTimeout(workPromise, job.id, opts.timeoutMs);
    } finally {
      clearInterval(heartbeat);
    }
  }

  private static async withHandlerTimeout<T>(work: Promise<T>, jobId: string, timeoutMs: number): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | null = null;
    try {
      return await Promise.race([
        work,
        new Promise<never>((_resolve, reject) => {
          // ref'd on purpose: the supervision deadline must fire even when
          // the hung work holds no event-loop handle of its own
          timer = setTimeout(() => reject(new JobHandlerTimeoutError(jobId, timeoutMs)), timeoutMs);
        }),
      ]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  /**
   * Contained raw (target-architecture §8, Invariant 7): the backoff requeue
   * stamps `run_at = now() + make_interval(secs => $n)` — interval arithmetic
   * on DB-server time; Prisma has no equivalent. Fenced on the claim token.
   */
  private async requeueWithBackoff(jobId: string, backoffSeconds: number, claimAttempt: number): Promise<boolean> {
    const updated = await this.database.prisma.$executeRawUnsafe(
      `UPDATE jobs SET status=$1, lease_until=NULL,
          run_at = now() + make_interval(secs => $2), updated_at = now()
       WHERE id=$3 AND status='${JOB_STATUS.CLAIMED}' AND attempts=$4`,
      JOB_STATUS.QUEUED,
      backoffSeconds,
      jobId,
      claimAttempt
    );
    return updated > 0;
  }

  /**
   * T24 retention: delete terminal (`done`/`failed`) jobs whose last write
   * (`updated_at`, stamped by the terminal transition) is older than
   * `JOB_LIMITS.TERMINAL_RETENTION_DAYS`, at most
   * `JOB_LIMITS.RETENTION_BATCH_SIZE` rows per call. Safe to delete:
   * terminal writes free the dedup key in the same statement (T04 —
   * `complete`/`finishFailed`/`failExhausted` all null `dedup_key`), so a
   * terminal row owns no live intent and nothing references it (the
   * `jobs` table has no inbound FKs); the retention window is far beyond
   * any webhook redelivery window. Live rows (`queued`/`claimed`) are
   * never touched. Returns the rows deleted.
   */
  async pruneTerminalJobs(): Promise<number> {
    const cutoff = new Date(Date.now() - JOB_LIMITS.TERMINAL_RETENTION_DAYS * 24 * 60 * 60 * 1000);
    const stale = await this.database.prisma.job.findMany({
      where: {
        status: { in: [JOB_STATUS.DONE, JOB_STATUS.FAILED] },
        updatedAt: { lt: cutoff },
      },
      select: { id: true },
      take: JOB_LIMITS.RETENTION_BATCH_SIZE,
    });
    if (stale.length === 0) return 0;
    const deleted = await this.database.prisma.job.deleteMany({
      where: { id: { in: stale.map(r => r.id) } },
    });
    return deleted.count;
  }

  /**
   * One sweep: reclaim expired claims (crash recovery), fail jobs whose
   * budget a crash exhausted, then claim-and-dispatch due queued jobs of the
   * kinds that have a handler registered here. Returns the jobs processed.
   * Handler errors route into {@link fail} — the sweep itself never throws.
   */
  async sweepDue(handlers: JobHandlers, opts?: SweepOptions): Promise<number> {
    const kinds = Object.keys(handlers) as JobKind[];
    const heartbeatMs = opts?.heartbeatMs ?? JOB_LIMITS.LEASE_HEARTBEAT_MS;
    const timeoutMs = opts?.timeoutMs ?? JOB_LIMITS.HANDLER_TIMEOUT_MS;
    let processed = 0;
    while (processed < JobQueue.SWEEP_MAX) {
      const job = (await this.reclaimExpired(kinds)) ?? (await this.claimNext(kinds));
      if (!job) break;
      processed++;
      try {
        // heartbeat + per-handler timeout: a long handler's lease keeps
        // extending (never reclaimed mid-run); a hung handler is failed
        // through the fenced path at the timeout and the sweep moves on
        await this.runWithLeaseHeartbeat(job, () => handlers[job.kind]?.(job) ?? Promise.resolve(undefined), {
          heartbeatMs,
          timeoutMs,
        });
        await this.complete(job.id, job.attempts);
      } catch (e: unknown) {
        await this.fail(job.id, e instanceof Error ? e.message : String(e), job.attempts);
      }
    }
    await this.failExhausted(kinds);
    return processed;
  }

  /**
   * Terminal-fail `claimed` jobs a crash left past the attempt cap.
   *
   * Contained raw (target-architecture §8, Invariant 7): the sweep compares
   * leases on DB-server time (`lease_until < now()`) and needs the failed
   * rows back in one atomic statement (`RETURNING`) to emit their events —
   * `updateMany` can neither compare against DB `now()` nor return rows.
   */
  private async failExhausted(kinds: readonly JobKind[]): Promise<void> {
    if (kinds.length === 0) return;
    const marks = kinds.map((_, i) => `$${i + 1}`).join(', ');
    const exhausted = await this.database.prisma.$queryRawUnsafe<
      {
        id: string;
        kind: JobKind;
        flowId: string | null;
      }[]
    >(
      `UPDATE jobs SET status=$${kinds.length + 1}, lease_until=NULL, dedup_key=NULL, updated_at=now()
       WHERE status='${JOB_STATUS.CLAIMED}' AND lease_until < now()
         AND attempts >= $${kinds.length + 2} AND kind IN (${marks})
       RETURNING id, kind, flow_id AS "flowId"`,
      ...kinds,
      JOB_STATUS.FAILED,
      JOB_LIMITS.MAX_ATTEMPTS
    );
    for (const job of exhausted) {
      await this.emitJobFailed(job.id, job.kind, job.flowId, 'claim lease expired after the attempt budget');
    }
  }

  private async finishFailed(
    jobId: string,
    kind: JobKind,
    flowId: string | null,
    error: string,
    claimAttempt: number
  ): Promise<boolean> {
    // terminal: free the dedup key too — a re-triggered intent for the same
    // target must be able to enqueue a fresh job (the failed row stays for
    // the audit trail). Fenced on the claim token: a stale holder gets
    // count 0 and NO event (the newer claim owns the job's outcome).
    const result = await this.database.prisma.job.updateMany({
      where: { id: jobId, status: JOB_STATUS.CLAIMED, attempts: claimAttempt },
      data: { status: JOB_STATUS.FAILED, leaseUntil: null, dedupKey: null },
    });
    if (result.count === 0) return false;
    await this.emitJobFailed(jobId, kind, flowId, error);
    return true;
  }

  private async emitJobFailed(jobId: string, kind: JobKind, flowId: string | null, error: string): Promise<void> {
    const message = `job ${kind} (${jobId}) failed after ${JOB_LIMITS.MAX_ATTEMPTS} attempts: ${error}`;
    if (flowId) {
      await this.database.emitEvent(flowId, null, EVENT_KIND.ERROR, message);
      return;
    }
    logger.error(message);
  }
}

/** Re-exported status type for callers that read job rows. */
