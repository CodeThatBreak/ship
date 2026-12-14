/**
 * Flow lifecycle reconciler passes (flow-lifecycle plan Stage 1.3): the
 * `Reconciler.reconcileFlowLifecycle()` pair driven by the poller tick.
 *
 *  - INV-F1: a quiescent `active` flow (zero blocking nodes, zero live jobs)
 *    whose last write is older than the settle window completes to `done`
 *    with exactly one completion event; a fresh write is protected by the
 *    recency window (DoneHandler's sub-second-gap guard, DB-clock).
 *  - INV-F2 blocks: a resting `failed` node (decision 2) and a live job
 *    (`queued`/`claimed`) keep the flow `active` past the window.
 *  - INV-F4 heal: a terminal flow holding a blocking node re-opens `active`
 *    with the re-open warning event.
 *  - Idempotency: a second pass is a no-op with no duplicate events.
 *
 * Terminal flow/node states are placed via fixture writes (the
 * `setFlowStatusForFixture` precedent — the authority owns every engine-
 * behavior write); the passes themselves run through the real `Reconciler`.
 *
 * Runs against the isolated dockerized Postgres test database
 * (AGENTS.md §1 — never a demo/real DB).
 */
import { testGet, testRun } from '@/tests/helpers/rawTestDb';
import { beforeAll, describe, expect, test } from 'vitest';
import { assignTestDatabase, resetTestDatabase } from '../helpers/testDatabase';
import { FlowHarness } from '../helpers/flowHarness';

assignTestDatabase();

const { db } = await import('@/lib/db/app');
const { flowEngine } = await import('@/lib/engine/flowEngine');
const { templateStore } = await import('@/lib/engine/templates/templateStore');
const { Reconciler } = await import('@/lib/engine/runtime/reconcile/reconciler');
const { FlowLifecycleAuthority } = await import('@/lib/engine/runtime/flowLifecycle/flowLifecycleAuthority');
const {
  FLOW_COMPLETED_EVENT,
  FLOW_REOPENED_EVENT,
  FLOW_SETTLE_SECONDS,
} = await import('@/lib/engine/runtime/flowLifecycle/constants/flowLifecycle');
const { JobQueue } = await import('@/lib/engine/runtime/jobs/jobQueue');
const { JOB_KIND } = await import('@/lib/engine/runtime/jobs/constants/jobVocabulary');
const { cancelDedupKey } = await import('@/lib/engine/runtime/jobs/utils/jobDedupKeys');

const harness = new FlowHarness({ db, flowEngine, templateStore });
const lifecycle = new FlowLifecycleAuthority();
const reconciler = new Reconciler({ lifecycle });

beforeAll(resetTestDatabase);

const flowStatusOf = async (flowId: string): Promise<string> => {
  const row = await testGet<{ status: string }>(`SELECT status FROM flows WHERE id=$1`, flowId);
  if (!row) throw new Error(`test: no flow row for ${flowId}`);
  return row.status;
};

/** Fixture setup ONLY: place the flow row in a status the engine cannot
 *  cheaply reach mid-test (the harness's node-fixture precedent — the
 *  authority and the engine own every engine-behavior write). */
const setFlowStatusForFixture = async (flowId: string, status: string): Promise<void> => {
  await testRun(`UPDATE flows SET status=$1, updated_at=$2 WHERE id=$3`, status, db.now(), flowId);
};

/** Fixture setup ONLY: age the flow's last write past a window (DB-clock —
 *  the settle comparison runs on the database server, so the fixture must
 *  backdate on the same clock). */
const backdateFlow = async (flowId: string, seconds: number): Promise<void> => {
  await testRun(`UPDATE flows SET updated_at = now() - make_interval(secs => $1) WHERE id=$2`, seconds, flowId);
};

const lifecycleEvents = async (flowId: string): Promise<{ type: string; message: string }[]> =>
  harness.events(flowId, { type: 'lifecycle' });

const completionEventsOf = async (flowId: string): Promise<number> =>
  (await lifecycleEvents(flowId)).filter(e => e.message === FLOW_COMPLETED_EVENT).length;

const reopenEventsOf = async (flowId: string): Promise<number> =>
  (await lifecycleEvents(flowId)).filter(e => e.message === FLOW_REOPENED_EVENT).length;

/** Fixture: one live job row on the flow through the real queue — `queued`,
 *  or `claimed` via the queue's own atomic claim. `jobTag` keeps the dedup
 *  key distinct per fixture intent. */
const seedLiveJob = async (
  flowId: string,
  jobTag: string,
  claimed: boolean
): Promise<{ id: string; attempts: number }> => {
  const jobs = new JobQueue();
  const { id: jobId } = await jobs.enqueue({
    kind: JOB_KIND.CANCEL,
    flowId,
    dedupKey: cancelDedupKey(flowId, jobTag),
    payload: { flowId, nodeKey: 'resolve' },
  });
  const claim = claimed ? await jobs.claimById(jobId) : null;
  return { id: jobId, attempts: claim?.attempts ?? 0 };
};

describe('the complete pass (INV-F1)', () => {
  test('a quiescent flow past the settle window completes to done with one completion event', async () => {
    const flowId = await harness.seedInlineFlow(
      [
        { key: 'plan', def: 'nt_plan', trigger: { type: 'manual' } },
        { key: 'resolve', def: 'nt_resolve', trigger: { type: 'manual' } },
      ],
      []
    );
    await harness.setNodeOutputForFixture(flowId, 'plan', 'done', { pushed: false });
    await harness.setNodeForFixture(flowId, 'resolve', 'skipped');
    await backdateFlow(flowId, FLOW_SETTLE_SECONDS * 2);

    await reconciler.reconcileFlowLifecycle();

    expect(await flowStatusOf(flowId)).toBe('done');
    expect(await completionEventsOf(flowId)).toBe(1);
  });

  test('a freshly written quiescent flow is protected by the recency window until its last write ages out', async () => {
    const flowId = await harness.seedInlineFlow(
      [
        { key: 'plan', def: 'nt_plan', trigger: { type: 'manual' } },
        { key: 'resolve', def: 'nt_resolve', trigger: { type: 'manual' } },
      ],
      []
    );
    await harness.setNodeOutputForFixture(flowId, 'plan', 'done', { pushed: false });
    await harness.setNodeForFixture(flowId, 'resolve', 'skipped');
    // fresh write (updated_at ≈ now): the settle window keeps it active
    await reconciler.reconcileFlowLifecycle();
    expect(await flowStatusOf(flowId)).toBe('active');
    expect(await completionEventsOf(flowId)).toBe(0);

    // once the last write ages past the window, the next pass completes it
    await backdateFlow(flowId, FLOW_SETTLE_SECONDS * 2);
    await reconciler.reconcileFlowLifecycle();
    expect(await flowStatusOf(flowId)).toBe('done');
    expect(await completionEventsOf(flowId)).toBe(1);
  });
});

describe('the complete pass respects the blocks (INV-F2)', () => {
  test('a resting failed node blocks auto-completion (locked decision 2)', async () => {
    const flowId = await harness.seedInlineFlow([{ key: 'build', def: 'nt_build', trigger: { type: 'manual' } }], []);
    await harness.setNodeForFixture(flowId, 'build', 'failed');
    await backdateFlow(flowId, FLOW_SETTLE_SECONDS * 2);

    await reconciler.reconcileFlowLifecycle();

    expect(await flowStatusOf(flowId)).toBe('active');
    expect(await completionEventsOf(flowId)).toBe(0);
  });

  test('a loop flow with an armed waiting node is never quiescent (E-R3 preserved)', async () => {
    const flowId = await harness.seedInlineFlow(
      [{ key: 'resolve', def: 'nt_resolve', trigger: { type: 'debounced', minutes: 10, wait_for: 'comments' } }],
      []
    );
    await flowEngine.waitsStore.armEntryCommentWaits(flowId);
    await backdateFlow(flowId, FLOW_SETTLE_SECONDS * 2);

    await reconciler.reconcileFlowLifecycle();

    expect(await harness.nodeStatus(flowId, 'resolve')).toBe('waiting');
    expect(await flowStatusOf(flowId)).toBe('active');
    expect(await completionEventsOf(flowId)).toBe(0);
  });

  test('a live job — queued, then claimed — blocks, and settling it unblocks', async () => {
    const flowId = await harness.seedInlineFlow([{ key: 'build', def: 'nt_build', trigger: { type: 'manual' } }], []);
    await backdateFlow(flowId, FLOW_SETTLE_SECONDS * 2);
    const queuedJob = await seedLiveJob(flowId, 'queued-intent', false);

    await reconciler.reconcileFlowLifecycle();
    expect(await flowStatusOf(flowId)).toBe('active');

    const jobs = new JobQueue();
    const claim = await jobs.claimById(queuedJob.id);
    if (!claim) throw new Error('expected the queued job to be claimable');
    await reconciler.reconcileFlowLifecycle();
    expect(await flowStatusOf(flowId)).toBe('active');

    // once the job lands its terminal, the flow is a completion candidate
    await jobs.complete(queuedJob.id, claim.attempts);
    await reconciler.reconcileFlowLifecycle();
    expect(await flowStatusOf(flowId)).toBe('done');
    expect(await completionEventsOf(flowId)).toBe(1);
  });
});

describe('the heal pass (INV-F4)', () => {
  test('a done flow holding a waiting node re-opens active with the re-open event', async () => {
    const flowId = await harness.seedInlineFlow(
      [{ key: 'resolve', def: 'nt_resolve', trigger: { type: 'debounced', minutes: 10, wait_for: 'comments' } }],
      []
    );
    await harness.setNodeForFixture(flowId, 'resolve', 'waiting');
    await setFlowStatusForFixture(flowId, 'done');

    await reconciler.reconcileFlowLifecycle();

    expect(await flowStatusOf(flowId)).toBe('active');
    expect(await reopenEventsOf(flowId)).toBe(1);
    expect(await completionEventsOf(flowId)).toBe(0);

    // idempotent: the healed flow is active with a blocking node — the
    // second pass neither re-opens (no-op) nor completes it
    await reconciler.reconcileFlowLifecycle();
    expect(await flowStatusOf(flowId)).toBe('active');
    expect(await reopenEventsOf(flowId)).toBe(1);
  });

  test('a failed flow holding a running node re-opens active with the re-open event', async () => {
    const flowId = await harness.seedInlineFlow([{ key: 'build', def: 'nt_build', trigger: { type: 'manual' } }], []);
    await harness.setNodeForFixture(flowId, 'build', 'running');
    await setFlowStatusForFixture(flowId, 'failed');

    await reconciler.reconcileFlowLifecycle();

    expect(await flowStatusOf(flowId)).toBe('active');
    expect(await reopenEventsOf(flowId)).toBe(1);
  });
});

describe('idempotency of the lifecycle passes', () => {
  test('a second pass on a completed flow emits no duplicate events and is a no-op', async () => {
    const flowId = await harness.seedInlineFlow(
      [
        { key: 'plan', def: 'nt_plan', trigger: { type: 'manual' } },
        { key: 'resolve', def: 'nt_resolve', trigger: { type: 'manual' } },
      ],
      []
    );
    await harness.setNodeOutputForFixture(flowId, 'plan', 'done', { pushed: false });
    await harness.setNodeForFixture(flowId, 'resolve', 'skipped');
    await backdateFlow(flowId, FLOW_SETTLE_SECONDS * 2);

    await reconciler.reconcileFlowLifecycle();
    expect(await flowStatusOf(flowId)).toBe('done');

    await reconciler.reconcileFlowLifecycle();
    expect(await flowStatusOf(flowId)).toBe('done');
    expect(await completionEventsOf(flowId)).toBe(1);
    expect(await reopenEventsOf(flowId)).toBe(0);
  });
});
