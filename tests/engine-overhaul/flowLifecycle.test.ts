/**
 * Flow status lifecycle (flow-lifecycle plan Stage 1.1–1.2): the
 * `FlowLifecycleAuthority`'s CAS pair and the `TransitionAuthority` re-open
 * choke point.
 *
 *  - INV-F1/F2 truth table: `completeIfQuiescent` completes only a flow with
 *    zero blocking nodes (`running`/`waiting`/`awaiting_approval`/`approved`/
 *    `failed` — a resting `failed` blocks, decision 2) and zero live jobs;
 *    `pending`/`done`/`skipped` nodes and terminal jobs do not block by
 *    status alone. (T07: a startable `pending` node with a satisfied join
 *    additionally blocks when the authority's pending check is wired —
 *    see pendingReconcile.test.ts; this file's bare authority has none.)
 *  - INV-F2 CAS race: a node claim landing between the candidate read and the
 *    CAS is refused at write time (the `NOT EXISTS` fence rides the UPDATE).
 *  - INV-F3 re-open: transitions landing a blocking status re-open a terminal
 *    flow — the `rearmWait` choke point and a `retry` claim, silently (no
 *    lifecycle event; pass-level announcements are Stage 1.3's, not ours).
 *
 * Terminal flow/node states are placed via fixture writes (the
 * `setNodeForFixture` precedent) and asserted through the engine's own
 * transitions.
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
const { FlowLifecycleAuthority } = await import('@/lib/engine/runtime/flowLifecycle/flowLifecycleAuthority');
const {
  FLOW_REOPENED_EVENT,
  LIVE_JOB_STATUSES,
  QUIESCENCE_BLOCKING_NODE_STATUSES,
} = await import('@/lib/engine/runtime/flowLifecycle/constants/flowLifecycle');
const { JobQueue } = await import('@/lib/engine/runtime/jobs/jobQueue');
const { JOB_KIND } = await import('@/lib/engine/runtime/jobs/constants/jobVocabulary');
const { cancelDedupKey } = await import('@/lib/engine/runtime/jobs/utils/jobDedupKeys');

const harness = new FlowHarness({ db, flowEngine, templateStore });
const lifecycle = new FlowLifecycleAuthority();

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

describe('completeIfQuiescent — the completion truth table (INV-F1/F2)', () => {
  test('a flow whose only nodes are pending/done/skipped and with no live jobs completes to done', async () => {
    const flowId = await harness.seedInlineFlow(
      [
        { key: 'plan', def: 'nt_plan', trigger: { type: 'manual' } },
        { key: 'resolve', def: 'nt_resolve', trigger: { type: 'manual' } },
      ],
      []
    );
    await harness.setNodeOutputForFixture(flowId, 'plan', 'done', {});
    await harness.setNodeForFixture(flowId, 'resolve', 'skipped');

    expect(await lifecycle.completeIfQuiescent(flowId)).toBe(true);
    expect(await flowStatusOf(flowId)).toBe('done');
  });

  test.each(QUIESCENCE_BLOCKING_NODE_STATUSES)('a %s node keeps the flow active', async status => {
    const flowId = await harness.seedInlineFlow([{ key: 'build', def: 'nt_build', trigger: { type: 'manual' } }], []);
    await harness.setNodeForFixture(flowId, 'build', status);

    expect(await lifecycle.completeIfQuiescent(flowId)).toBe(false);
    expect(await flowStatusOf(flowId)).toBe('active');
  });

  test('live jobs block — queued and claimed — and a done job does not', async () => {
    const flowId = await harness.seedInlineFlow([{ key: 'build', def: 'nt_build', trigger: { type: 'manual' } }], []);
    // all nodes rest pending (dormant — they do not block)
    const queuedJob = await seedLiveJob(flowId, 'queued-intent', false);
    expect(await lifecycle.completeIfQuiescent(flowId)).toBe(false);
    expect(await flowStatusOf(flowId)).toBe('active');

    // claimed counts as live too — a second intent, claimed by the queue
    const claimedJob = await seedLiveJob(flowId, 'claimed-intent', true);
    expect(await lifecycle.completeIfQuiescent(flowId)).toBe(false);

    // once both jobs land their terminals, the flow is quiescent again
    const jobs = new JobQueue();
    const queuedClaim = await jobs.claimById(queuedJob.id);
    if (!queuedClaim) throw new Error('expected the queued job to be claimable');
    await jobs.complete(queuedJob.id, queuedClaim.attempts);
    await jobs.complete(claimedJob.id, claimedJob.attempts);
    expect(await lifecycle.completeIfQuiescent(flowId)).toBe(true);
    expect(await flowStatusOf(flowId)).toBe('done');
  });

  test('an already-terminal flow is not re-completed (the CAS misses)', async () => {
    const flowId = await harness.seedInlineFlow([{ key: 'plan', def: 'nt_plan', trigger: { type: 'manual' } }], []);
    await setFlowStatusForFixture(flowId, 'done');

    expect(await lifecycle.completeIfQuiescent(flowId)).toBe(false);
    expect(await flowStatusOf(flowId)).toBe('done');
  });
});

describe('the CAS re-check at write time (INV-F2)', () => {
  test('a claim landing after the candidate read is refused by the UPDATE fence', async () => {
    const flowId = await harness.seedInlineFlow(
      [{ key: 'resolve', def: 'nt_resolve', trigger: { type: 'manual' } }],
      []
    );
    // candidate state: the node rests done — a Stage 1.3 candidate read would call it quiescent
    await harness.setNodeOutputForFixture(flowId, 'resolve', 'done', { pushed: false });
    const nodeMarks = QUIESCENCE_BLOCKING_NODE_STATUSES.map((_, i) => `$${2 + i}`).join(', ');
    const jobMarkStart = 2 + QUIESCENCE_BLOCKING_NODE_STATUSES.length;
    const jobMarks = LIVE_JOB_STATUSES.map((_, i) => `$${jobMarkStart + i}`).join(', ');
    const candidate = await testGet<{ nodes: string; jobs: string }>(
      `SELECT
         (SELECT count(*)::text FROM nodes WHERE flow_id=$1 AND status IN (${nodeMarks})) AS nodes,
         (SELECT count(*)::text FROM jobs WHERE flow_id=$1 AND status IN (${jobMarks})) AS jobs`,
      flowId,
      ...QUIESCENCE_BLOCKING_NODE_STATUSES,
      ...LIVE_JOB_STATUSES
    );
    if (!candidate) throw new Error('test: candidate read returned nothing');
    expect(candidate.nodes).toBe('0');
    expect(candidate.jobs).toBe('0');

    // the race: the node is claimed through the engine BEFORE the CAS runs
    await harness.claimNode(flowId, 'resolve', 'manualResolve');

    // the CAS re-checks NOT EXISTS at write time — no false completion
    expect(await lifecycle.completeIfQuiescent(flowId)).toBe(false);
    expect(await flowStatusOf(flowId)).toBe('active');
    expect(await harness.nodeStatus(flowId, 'resolve')).toBe('running');
  });
});

describe('reopenIfTerminal (direct)', () => {
  test('a done flow re-opens active; an active flow is a no-op', async () => {
    const flowId = await harness.seedInlineFlow([{ key: 'plan', def: 'nt_plan', trigger: { type: 'manual' } }], []);
    await setFlowStatusForFixture(flowId, 'done');

    expect(await lifecycle.reopenIfTerminal(flowId)).toBe(true);
    expect(await flowStatusOf(flowId)).toBe('active');
    // the common case: already active — silent no-op, never a throw
    expect(await lifecycle.reopenIfTerminal(flowId)).toBe(false);
    expect(await flowStatusOf(flowId)).toBe('active');
  });
});

describe('the re-open choke point in TransitionAuthority (INV-F3)', () => {
  test('rearmAfterCycle on a done flow re-opens it through the real WaitStore', async () => {
    const flowId = await harness.seedInlineFlow(
      [{ key: 'resolve', def: 'nt_resolve', trigger: { type: 'debounced', minutes: 10, wait_for: 'comments' } }],
      []
    );
    await harness.setNodeOutputForFixture(flowId, 'resolve', 'done', { pushed: false });
    await setFlowStatusForFixture(flowId, 'done');

    await flowEngine.postTerminal(flowId, 'resolve');

    // the re-arm went through the declared transition; the flow re-opened
    // with it (in one transaction — the write-side half of INV-F3)
    expect(await harness.nodeStatus(flowId, 'resolve')).toBe('waiting');
    expect(await flowStatusOf(flowId)).toBe('active');
    expect(flowEngine.transitions.records(flowId).some(r => r.key === 'rearmWait')).toBe(true);
    // the choke-point reopen is silent — pass-level events are Stage 1.3's
    const events = await harness.events(flowId, { type: 'lifecycle' });
    expect(events.some(e => e.message === FLOW_REOPENED_EVENT)).toBe(false);
  });

  test('a retry claim on a done flow re-opens it', async () => {
    const flowId = await harness.seedInlineFlow([{ key: 'plan', def: 'nt_plan', trigger: { type: 'manual' } }], []);
    await harness.setNodeForFixture(flowId, 'plan', 'failed');
    await setFlowStatusForFixture(flowId, 'done');

    await harness.claimNode(flowId, 'plan', 'retry');

    expect(await harness.nodeStatus(flowId, 'plan')).toBe('running');
    expect(await flowStatusOf(flowId)).toBe('active');
  });

  test('a blocking transition on an active flow leaves it untouched (the reopen no-ops)', async () => {
    const flowId = await harness.seedInlineFlow(
      [{ key: 'resolve', def: 'nt_resolve', trigger: { type: 'debounced', minutes: 10, wait_for: 'comments' } }],
      []
    );
    await flowEngine.waitsStore.armEntryCommentWaits(flowId);

    expect(await harness.nodeStatus(flowId, 'resolve')).toBe('waiting');
    expect(await flowStatusOf(flowId)).toBe('active');
  });
});
