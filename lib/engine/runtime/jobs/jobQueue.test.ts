/**
 * JobQueue (engine overhaul step 03, Invariant 7): write-ahead enqueue with
 * dedup, atomic claim (exclusive under concurrent claimers), lease-expiry
 * re-claim, and the bounded attempts→failed budget.
 */
import { testAll, testGet, testRun } from '@/tests/helpers/rawTestDb';
import { beforeAll, describe, expect, it } from 'vitest';
import { assignTestDatabase, resetTestDatabase } from '../../../../tests/helpers/testDatabase';

assignTestDatabase();

const { db } = await import('../../../db/app');
const { JobQueue } = await import('./jobQueue');
const { JOB_KIND, JOB_STATUS } = await import('./constants/jobVocabulary');

const queue = () => new JobQueue();

beforeAll(resetTestDatabase);

describe('JobQueue enqueue dedup', () => {
  it('a retried delivery with the same dedup key lands in the same row', async () => {
    const q = queue();
    const first = await q.enqueue({
      kind: JOB_KIND.WEBHOOK_DELIVERY,
      dedupKey: 'hook:hk_dedup:msg_1',
      payload: { source: 'gitlab', body: {} },
    });
    const retry = await q.enqueue({
      kind: JOB_KIND.WEBHOOK_DELIVERY,
      dedupKey: 'hook:hk_dedup:msg_1',
      payload: { source: 'gitlab', body: {} },
    });
    expect(first.deduplicated).toBe(false);
    expect(retry.deduplicated).toBe(true);
    const rows = await testAll<{ count: string }>(
      `SELECT COUNT(*) AS count FROM jobs WHERE dedup_key='hook:hk_dedup:msg_1'`
    );
    expect(Number(rows[0].count)).toBe(1);
  });
});

describe('JobQueue complete frees the dedup key (T04)', () => {
  it('completion frees the key atomically, so the same target can enqueue again', async () => {
    const q = queue();
    const { id } = await q.enqueue({
      kind: JOB_KIND.CANCEL,
      dedupKey: 'cancel:flw_t04_complete:build',
      payload: {},
    });
    const job = await q.claimById(id);
    if (!job) throw new Error('expected the enqueued job to be claimable');
    // while the intent is live the key still dedups
    const liveRetry = await q.enqueue({
      kind: JOB_KIND.CANCEL,
      dedupKey: 'cancel:flw_t04_complete:build',
      payload: {},
    });
    expect(liveRetry.deduplicated).toBe(true);

    expect(await q.complete(id, job.attempts)).toBe(true);
    const row = await testGet<{ status: string; dedupKey: string | null }>(
      `SELECT status, dedup_key AS "dedupKey" FROM jobs WHERE id=$1`,
      id
    );
    expect(row?.status).toBe(JOB_STATUS.DONE);
    expect(row?.dedupKey).toBeNull();

    // a later intent for the same target enqueues a FRESH job — no manual free
    const again = await q.enqueue({
      kind: JOB_KIND.CANCEL,
      dedupKey: 'cancel:flw_t04_complete:build',
      payload: {},
    });
    expect(again.deduplicated).toBe(false);
    expect(again.id).not.toBe(id);
  });

  it("a stale holder's complete frees nothing — the newer claim keeps its key", async () => {
    const q = queue();
    const { id } = await q.enqueue({
      kind: JOB_KIND.MR_CREATE,
      dedupKey: 'mr_create:flw_t04_stale:_',
      payload: {},
    });
    const first = await q.claimById(id);
    if (!first) throw new Error('expected the enqueued job to be claimable');
    await testRun(`UPDATE jobs SET lease_until = now() - interval '1 second' WHERE id=$1`, id);
    const second = await q.reclaimExpired([JOB_KIND.MR_CREATE]);
    if (!second || second.id !== id) throw new Error('expected the expired claim to be reclaimable');

    expect(await q.complete(id, first.attempts)).toBe(false);
    const owned = await testGet<{ status: string; dedupKey: string | null }>(
      `SELECT status, dedup_key AS "dedupKey" FROM jobs WHERE id=$1`,
      id
    );
    expect(owned?.status).toBe(JOB_STATUS.CLAIMED);
    expect(owned?.dedupKey).toBe('mr_create:flw_t04_stale:_');

    expect(await q.complete(id, second.attempts)).toBe(true);
    const done = await testGet<{ status: string; dedupKey: string | null }>(
      `SELECT status, dedup_key AS "dedupKey" FROM jobs WHERE id=$1`,
      id
    );
    expect(done?.status).toBe(JOB_STATUS.DONE);
    expect(done?.dedupKey).toBeNull();
  });
});

describe('JobQueue dispatchInline envelope (T35)', () => {
  it('dispatches under the claim, returns the handler result, and completes (freeing the dedup key)', async () => {
    const q = queue();
    const seen: string[] = [];
    const verdict = await q.dispatchInline({
      kind: JOB_KIND.WEBHOOK_DELIVERY,
      dedupKey: 'hook:hk_inline_ok:msg_1',
      payload: { source: 'gitlab', body: {} },
      handler: async job => {
        seen.push(job.id);
        return { resumedNodeKey: 'gate' };
      },
    });
    expect(verdict.outcome).toBe('dispatched');
    if (verdict.outcome !== 'dispatched') throw new Error('expected dispatched');
    expect(verdict.result).toEqual({ resumedNodeKey: 'gate' });
    expect(seen).toEqual([verdict.jobId]);
    const row = await testGet<{ status: string; dedupKey: string | null }>(
      `SELECT status, dedup_key AS "dedupKey" FROM jobs WHERE id=$1`,
      verdict.jobId
    );
    expect(row?.status).toBe(JOB_STATUS.DONE);
    expect(row?.dedupKey).toBeNull();
  });

  it('a live dedup key deduplicates without running the handler', async () => {
    const q = queue();
    await q.enqueue({
      kind: JOB_KIND.WEBHOOK_DELIVERY,
      dedupKey: 'hook:hk_inline_dedup:msg_1',
      payload: {},
    });
    let handled = 0;
    const verdict = await q.dispatchInline({
      kind: JOB_KIND.WEBHOOK_DELIVERY,
      dedupKey: 'hook:hk_inline_dedup:msg_1',
      payload: {},
      handler: async () => {
        handled++;
      },
    });
    expect(verdict.outcome).toBe('deduplicated');
    expect(handled).toBe(0);
  });

  it('a handler failure requeues with backoff, then terminal-fails at the cap when revived per attempt', async () => {
    const q = queue();
    let handled = 0;
    const failing = {
      kind: JOB_KIND.SCHEDULE_FIRE,
      dedupKey: 'template:tpl_inline_fail:1',
      payload: {},
      reviveDeduped: true,
      handler: async () => {
        handled++;
        throw new Error('inline boom');
      },
    };
    const deliveries: string[] = [];
    let failedJobId: string | null = null;
    for (let i = 0; i < 6; i++) {
      const verdict = await q.dispatchInline(failing);
      if (verdict.outcome !== 'failed') throw new Error(`expected failed, got ${verdict.outcome}`);
      deliveries.push(verdict.delivery);
      failedJobId = verdict.jobId;
      if (i === 0) expect(verdict.error).toBeInstanceOf(Error);
      if (verdict.delivery === 'failed') break;
    }
    expect(deliveries).toEqual(['requeued', 'requeued', 'requeued', 'requeued', 'failed']);
    expect(handled).toBe(5);
    if (!failedJobId) throw new Error('expected a failed job id');
    const row = await testGet<{ status: string; dedupKey: string | null }>(
      `SELECT status, dedup_key AS "dedupKey" FROM jobs WHERE id=$1`,
      failedJobId
    );
    expect(row?.status).toBe(JOB_STATUS.FAILED);
    expect(row?.dedupKey).toBeNull();
  });

  it("onFailure 'leaveClaimed' rethrows and leaves the claim for lease-expiry reclaim (cancel shape)", async () => {
    const q = queue();
    await expect(
      q.dispatchInline({
        kind: JOB_KIND.CANCEL,
        dedupKey: 'cancel:flw_inline_leave:build',
        payload: {},
        onFailure: 'leaveClaimed',
        handler: async () => {
          throw new Error('cancel boom');
        },
      })
    ).rejects.toThrow('cancel boom');
    const row = await testGet<{ status: string; dedupKey: string | null; attempts: number }>(
      `SELECT status, dedup_key AS "dedupKey", attempts FROM jobs WHERE dedup_key='cancel:flw_inline_leave:build'`
    );
    expect(row?.status).toBe(JOB_STATUS.CLAIMED);
    expect(row?.attempts).toBe(1);
  });

  it("completion 'handler' leaves completion to the handler (the MR-create persist shape)", async () => {
    const q = queue();
    const verdict = await q.dispatchInline({
      kind: JOB_KIND.MR_CREATE,
      dedupKey: 'mr_create:flw_inline_handler:_',
      payload: {},
      completion: 'handler',
      handler: async job => {
        await q.complete(job.id, job.attempts);
        return 'created';
      },
    });
    expect(verdict.outcome).toBe('dispatched');
    if (verdict.outcome !== 'dispatched') throw new Error('expected dispatched');
    const row = await testGet<{ status: string }>(
      `SELECT status FROM jobs WHERE id=$1`,
      verdict.jobId
    );
    expect(row?.status).toBe(JOB_STATUS.DONE);
  });
});

describe('JobQueue claim exclusivity', () => {
  it('two concurrent claimers never get the same job', async () => {
    const q = queue();
    await q.enqueue({ kind: JOB_KIND.SCHEDULE_FIRE, dedupKey: 'template:tpl_x:1', payload: {} });
    await q.enqueue({ kind: JOB_KIND.SCHEDULE_FIRE, dedupKey: 'template:tpl_x:2', payload: {} });
    const [a, b] = await Promise.all([q.claimNext([JOB_KIND.SCHEDULE_FIRE]), q.claimNext([JOB_KIND.SCHEDULE_FIRE])]);
    if (!a || !b) throw new Error('expected two claimable jobs');
    expect(a.id).not.toBe(b.id);
    // a claimed row is not claimable again — by id or by sweep
    expect(await q.claimById(a.id)).toBeNull();
    expect(await q.claimNext([JOB_KIND.SCHEDULE_FIRE])).toBeNull();
    // kinds without a dispatcher are never claimed by the sweep filters
    expect(await q.claimNext([JOB_KIND.WAIT_FIRE])).toBeNull();
  });
});

describe('JobQueue lease expiry', () => {
  it('a claim whose lease lapsed is reclaimable (crash window)', async () => {
    const q = queue();
    const { id } = await q.enqueue({
      kind: JOB_KIND.WEBHOOK_DELIVERY,
      dedupKey: 'hook:hk_lease:msg_1',
      payload: {},
    });
    const first = await q.claimById(id);
    if (!first) throw new Error('expected the enqueued job to be claimable');
    expect(first.attempts).toBe(1);
    // simulate the crash: the claim lease lapses before done
    await testRun(`UPDATE jobs SET lease_until = now() - interval '1 second' WHERE id=$1`, id);
    const reclaimed = await q.reclaimExpired([JOB_KIND.WEBHOOK_DELIVERY]);
    if (!reclaimed) throw new Error('expected the expired claim to be reclaimable');
    expect(reclaimed.id).toBe(id);
    expect(reclaimed.attempts).toBe(2);
  });
});

describe('JobQueue attempts budget', () => {
  it('a failing job requeues with backoff, then lands failed with an event', async () => {
    const q = queue();
    const flowId = 'flw_jobfail';
    await testRun(
      `INSERT INTO tasks (id, type, key, summary, status, issue_type, priority) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      'task_jobfail',
      'generic',
      'TST-J',
      'jobfail',
      'open',
      'task',
      'P2'
    );
    await testRun(
      `INSERT INTO flows (id, task_id, name, status, created_at, updated_at) VALUES ($1,$2,$3,$4,$5,$6)`,
      flowId,
      'task_jobfail',
      'jobfail',
      'active',
      db.now(),
      db.now()
    );
    const { id } = await q.enqueue({
      kind: JOB_KIND.SCHEDULE_FIRE,
      flowId,
      dedupKey: 'template:tpl_fail:1',
      payload: {},
    });
    let outcome: 'requeued' | 'failed' | 'lost' = 'requeued';
    for (let attempt = 0; attempt < 6; attempt++) {
      const job = (await q.claimById(id)) ?? (await q.reclaimExpired([JOB_KIND.SCHEDULE_FIRE]));
      if (!job) break;
      outcome = await q.fail(id, 'boom', job.attempts);
      if (outcome === 'failed') break;
    }
    expect(outcome).toBe('failed');
    const row = await testGet<{ status: string; dedupKey: string | null }>(
      `SELECT status, dedup_key AS "dedupKey" FROM jobs WHERE id=$1`,
      id
    );
    expect(row?.status).toBe(JOB_STATUS.FAILED);
    // terminal failure frees the dedup key (T03 acceptance / T04 coordination)
    expect(row?.dedupKey).toBeNull();
    const event = await testGet<{ message: string }>(
      `SELECT message FROM events WHERE flow_id=$1 AND type='error' AND message LIKE '%schedule_fire%'`,
      flowId
    );
    expect(event?.message).toContain('failed after 5 attempts');
  });
});

describe('JobQueue retention (T24)', () => {
  const seedJob = async (id: string, status: string, ageDays: number): Promise<void> => {
    await testRun(
      `INSERT INTO jobs (id, kind, status, dedup_key, run_at, created_at, updated_at)
       VALUES ($1,'webhook_delivery',$2,NULL,now(), now() - ($3 || ' days')::interval, now() - ($3 || ' days')::interval)`,
      id,
      status,
      String(ageDays)
    );
  };

  it('prunes only terminal jobs older than the retention window', async () => {
    const q = queue();
    await seedJob('job_ret_old_done', 'done', 31);
    await seedJob('job_ret_old_failed', 'failed', 90);
    await seedJob('job_ret_recent_done', 'done', 1);
    await seedJob('job_ret_old_queued', 'queued', 90);
    await seedJob('job_ret_old_claimed', 'claimed', 90);

    const deleted = await q.pruneTerminalJobs();
    expect(deleted).toBe(2);

    for (const gone of ['job_ret_old_done', 'job_ret_old_failed']) {
      expect(await testGet<{ id: string }>(`SELECT id FROM jobs WHERE id=$1`, gone)).toBeUndefined();
    }
    for (const kept of ['job_ret_recent_done', 'job_ret_old_queued', 'job_ret_old_claimed']) {
      const row = await testGet<{ id: string }>(`SELECT id FROM jobs WHERE id=$1`, kept);
      expect(row?.id).toBe(kept);
    }
  });
});

describe('JobQueue sweepDue', () => {
  it('dispatches a claimed job through the handler and marks it done', async () => {
    const q = queue();
    const { id } = await q.enqueue({
      kind: JOB_KIND.SCHEDULE_FIRE,
      dedupKey: 'template:tpl_sweep:1',
      payload: {},
    });
    const handled: string[] = [];
    const processed = await q.sweepDue({
      [JOB_KIND.SCHEDULE_FIRE]: async job => {
        handled.push(job.id);
      },
    });
    expect(processed).toBe(1);
    expect(handled).toEqual([id]);
    const row = await testGet<{ status: string }>(`SELECT status FROM jobs WHERE id=$1`, id);
    expect(row?.status).toBe(JOB_STATUS.DONE);
  });

  it('a handler error requeues the job instead of losing it', async () => {
    const q = queue();
    const { id } = await q.enqueue({
      kind: JOB_KIND.SCHEDULE_FIRE,
      dedupKey: 'template:tpl_err:1',
      payload: {},
    });
    await q.sweepDue({
      [JOB_KIND.SCHEDULE_FIRE]: async () => {
        throw new Error('dispatch exploded');
      },
    });
    const row = await testGet<{ status: string; attempts: number }>(
      `SELECT status, attempts FROM jobs WHERE id=$1`,
      id
    );
    expect(row?.status).toBe(JOB_STATUS.QUEUED);
    expect(row?.attempts).toBe(1);
  });
});

describe('JobQueue lease heartbeat + reclaim fencing', () => {
  it('heartbeat extends the lease so reclaim skips the job; a stale heartbeat loses', async () => {
    const q = queue();
    const { id } = await q.enqueue({
      kind: JOB_KIND.WEBHOOK_DELIVERY,
      dedupKey: 'hook:hk_hb:msg_1',
      payload: {},
    });
    const first = await q.claimById(id);
    if (!first) throw new Error('expected the enqueued job to be claimable');
    // the lease lapses (a long handler outliving LEASE_SECONDS) — the
    // heartbeat re-extends it on DB time, fenced on the claim token
    await testRun(`UPDATE jobs SET lease_until = now() - interval '1 second' WHERE id=$1`, id);
    expect(await q.heartbeatLease(id, first.attempts)).toBe(true);
    const live = await testGet<{ live: boolean }>(`SELECT lease_until > now() AS live FROM jobs WHERE id=$1`, id);
    expect(live?.live).toBe(true);
    const reclaimed = await q.reclaimExpired([JOB_KIND.WEBHOOK_DELIVERY]);
    expect(reclaimed?.id).not.toBe(id);
    // once the lease truly lapses unheartbeated, reclaim wins and the old
    // token's heartbeat is a no-op
    await testRun(`UPDATE jobs SET lease_until = now() - interval '1 second' WHERE id=$1`, id);
    const second = await q.reclaimExpired([JOB_KIND.WEBHOOK_DELIVERY]);
    if (!second || second.id !== id) throw new Error('expected the lapsed claim to be reclaimable');
    expect(second.attempts).toBe(first.attempts + 1);
    expect(await q.heartbeatLease(id, first.attempts)).toBe(false);
    expect(await q.heartbeatLease(id, second.attempts)).toBe(true);
  });

  it('a stale worker cannot complete or fail a job owned by a newer claim', async () => {
    const q = queue();
    const { id } = await q.enqueue({
      kind: JOB_KIND.SCHEDULE_FIRE,
      dedupKey: 'template:tpl_fence:1',
      payload: {},
    });
    const first = await q.claimById(id);
    if (!first) throw new Error('expected the enqueued job to be claimable');
    await testRun(`UPDATE jobs SET lease_until = now() - interval '1 second' WHERE id=$1`, id);
    const second = await q.reclaimExpired([JOB_KIND.SCHEDULE_FIRE]);
    if (!second || second.id !== id) throw new Error('expected the expired claim to be reclaimable');

    // the stale holder's terminal writes are no-ops, not overwrites
    expect(await q.complete(id, first.attempts)).toBe(false);
    expect(await q.fail(id, 'stale boom', first.attempts)).toBe('lost');
    const owned = await testGet<{ status: string; attempts: number }>(
      `SELECT status, attempts FROM jobs WHERE id=$1`,
      id
    );
    expect(owned?.status).toBe(JOB_STATUS.CLAIMED);
    expect(owned?.attempts).toBe(second.attempts);

    // the current holder completes normally
    expect(await q.complete(id, second.attempts)).toBe(true);
    const done = await testGet<{ status: string }>(`SELECT status FROM jobs WHERE id=$1`, id);
    expect(done?.status).toBe(JOB_STATUS.DONE);
  });
});

describe('JobQueue sweep supervision (fake long/hung handlers)', () => {
  const sleep = (ms: number): Promise<void> => new Promise(resolve => setTimeout(resolve, ms));

  it('a handler running past the lease is heartbeated, never dispatched twice', async () => {
    const q = queue();
    const { id } = await q.enqueue({
      kind: JOB_KIND.SCHEDULE_FIRE,
      dedupKey: 'template:tpl_long:1',
      payload: {},
    });
    let handled = 0;
    let reclaimedDuringRun: string | null | undefined;
    const processed = await q.sweepDue(
      {
        [JOB_KIND.SCHEDULE_FIRE]: async job => {
          handled++;
          // simulate time blowing past the claim lease mid-handler: the
          // sweep heartbeat (20ms) must re-extend it before any reclaim
          await testRun(`UPDATE jobs SET lease_until = now() - interval '1 second' WHERE id=$1`, job.id);
          await sleep(90);
          reclaimedDuringRun = (await q.reclaimExpired([JOB_KIND.SCHEDULE_FIRE]))?.id ?? null;
        },
      },
      { heartbeatMs: 20, timeoutMs: 5_000 }
    );
    expect(processed).toBe(1);
    expect(handled).toBe(1);
    expect(reclaimedDuringRun).not.toBe(id);
    const row = await testGet<{ status: string }>(`SELECT status FROM jobs WHERE id=$1`, id);
    expect(row?.status).toBe(JOB_STATUS.DONE);
  });

  it('a hung handler is timed out and requeued; its orphaned late writes lose the fence', async () => {
    const q = queue();
    const { id } = await q.enqueue({
      kind: JOB_KIND.SCHEDULE_FIRE,
      dedupKey: 'template:tpl_timeout:1',
      payload: {},
    });
    let orphanComplete: boolean | null = null;
    const startedAt = Date.now();
    const processed = await q.sweepDue(
      {
        [JOB_KIND.SCHEDULE_FIRE]: async job => {
          await sleep(600);
          // the orphaned handler wakes after abandonment and tries to
          // complete with its (now superseded) claim token
          orphanComplete = await q.complete(job.id, job.attempts);
        },
      },
      { heartbeatMs: 20, timeoutMs: 50 }
    );
    const elapsedMs = Date.now() - startedAt;
    // the tick was not stalled for the handler's full 600ms
    expect(processed).toBe(1);
    expect(elapsedMs).toBeLessThan(400);
    const requeued = await testGet<{ status: string; attempts: number }>(
      `SELECT status, attempts FROM jobs WHERE id=$1`,
      id
    );
    expect(requeued?.status).toBe(JOB_STATUS.QUEUED);
    expect(requeued?.attempts).toBe(1);

    await sleep(700); // let the orphan wake and attempt its stale complete
    expect(orphanComplete).toBe(false);
    const afterOrphan = await testGet<{ status: string }>(`SELECT status FROM jobs WHERE id=$1`, id);
    expect(afterOrphan?.status).toBe(JOB_STATUS.QUEUED);
  }, 15_000);
});
