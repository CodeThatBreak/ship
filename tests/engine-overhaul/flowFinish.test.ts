/**
 * Manual Mark-finished (flow-lifecycle plan Stage 1.4): the stale-flow
 * escape hatch — a human closes a flow whose work cannot settle.
 *
 *  - Refusals: any `running` node is a typed ConflictError ("stop the run
 *    first", flow row untouched) and a terminal flow refuses a second finish
 *    (a typed conflict, not a silent no-op).
 *  - Cascade: held nodes (`waiting`/`awaiting_approval`) are cancelled
 *    through the existing cancel journal — the abandoned listener lands
 *    `failed`, a `pending` node stays untouched. An `approved` node takes
 *    the declared `finishApproved` forced terminal (`approved -> done`,
 *    T09) so the flow stays terminal instead of being re-opened by the
 *    heal pass over the blocking `approved` status.
 *  - Verdict (locked decision 4): `failed` when failed nodes exist at close
 *    time — a cancelled listener IS a failed node — else `done`.
 *  - The action route accepts `{ action: 'finish' }`.
 *
 * Runs against the isolated dockerized Postgres test database
 * (AGENTS.md §1 — never a demo/real DB).
 */
import { beforeAll, describe, expect, test } from 'vitest';
import { assignTestDatabase, resetTestDatabase } from '../helpers/testDatabase';
import { FlowHarness } from '../helpers/flowHarness';

assignTestDatabase();

const { db } = await import('@/lib/db/app');
const { flowEngine } = await import('@/lib/engine/flowEngine');
const { templateStore } = await import('@/lib/engine/templates/templateStore');
const { FLOW_ACTION, FLOW_STATUS } = await import('@/constants/flow');
const { ConflictError } = await import('@/lib/errors');
const { testGet } = await import('@/tests/helpers/rawTestDb');
const { FLOW_FINISHED_EVENT } = await import('@/lib/engine/flow/constants/flowFinish');
const { FLOW_REOPENED_EVENT } = await import('@/lib/engine/runtime/flowLifecycle/constants/flowLifecycle');
const { Reconciler } = await import('@/lib/engine/runtime/reconcile/reconciler');
const { POST } = await import('@/app/api/flows/[id]/action/route');

const harness = new FlowHarness({ db, flowEngine, templateStore });

beforeAll(resetTestDatabase);

const flowStatusOf = async (flowId: string): Promise<string> => {
  const row = await testGet<{ status: string }>(`SELECT status FROM flows WHERE id=$1`, flowId);
  if (!row) throw new Error(`test: no flow row for ${flowId}`);
  return row.status;
};

/** Invoke the route handler directly — params come as a Promise in Next 15. */
const callAction = (flowId: string, body: unknown): Promise<Response> =>
  POST(
    new Request(`http://localhost/api/flows/${flowId}/action`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ id: flowId }) }
  );

describe('FlowFinishService refusals', () => {
  test('a flow with a running node is refused with "stop the run first" and the flow row is unchanged', async () => {
    const flowId = await harness.seedInlineFlow([{ key: 'build', def: 'nt_build', trigger: { type: 'manual' } }], []);
    await harness.setNodeForFixture(flowId, 'build', 'running');

    await expect(flowEngine.finish(flowId)).rejects.toThrow(/stop the run first/);
    await expect(flowEngine.finish(flowId)).rejects.toBeInstanceOf(ConflictError);
    expect(await flowStatusOf(flowId)).toBe('active');
    expect(await harness.nodeStatus(flowId, 'build')).toBe('running');
  });

  test('a second finish on a terminal flow is a typed ConflictError', async () => {
    const flowId = await harness.seedInlineFlow([{ key: 'plan', def: 'nt_plan', trigger: { type: 'manual' } }], []);

    await flowEngine.finish(flowId); // first close: all-pending ⇒ done
    expect(await flowStatusOf(flowId)).toBe('done');

    await expect(flowEngine.finish(flowId)).rejects.toBeInstanceOf(ConflictError);
    expect(await flowStatusOf(flowId)).toBe('done');
  });
});

describe('FlowFinishService cascade', () => {
  test('an abandoned waiting listener is cancelled and a pending node is untouched', async () => {
    const flowId = await harness.seedInlineFlow(
      [
        { key: 'resolve', def: 'nt_resolve', trigger: { type: 'debounced', minutes: 10, wait_for: 'comments' } },
        { key: 'plan', def: 'nt_plan', trigger: { type: 'manual' } },
      ],
      []
    );
    await harness.setNodeForFixture(flowId, 'resolve', 'waiting');

    await flowEngine.finish(flowId);

    // the cancel journal landed the listener terminal; the dormant node rests
    expect(await harness.nodeStatus(flowId, 'resolve')).toBe('failed');
    expect(await harness.nodeStatus(flowId, 'plan')).toBe('pending');
    // a cancelled node IS a failed node at close time — the verdict is failed
    expect(await flowStatusOf(flowId)).toBe('failed');
    // the cancel journal path ran (the intent was journaled and completed)
    const job = await testGet<{ status: string }>(
      `SELECT status FROM jobs WHERE flow_id=$1 AND kind='cancel' ORDER BY created_at DESC LIMIT 1`,
      flowId
    );
    expect(job?.status).toBe('done');
  });

  test('an approved plan node is force-finished to done and the next reconcile does not re-open the flow (T09)', async () => {
    const flowId = await harness.seedInlineFlow(
      [
        { key: 'plan', def: 'nt_plan', trigger: { type: 'manual' } },
        { key: 'build', def: 'nt_build', trigger: { type: 'manual' } },
      ],
      []
    );
    await harness.setNodeForFixture(flowId, 'plan', 'approved');

    await flowEngine.finish(flowId);

    // the declared forced terminal landed the approved node on the success
    // terminal, consistent with the done verdict (no failed nodes at close)
    expect(await harness.nodeStatus(flowId, 'plan')).toBe('done');
    expect(await harness.nodeStatus(flowId, 'build')).toBe('pending');
    expect(await flowStatusOf(flowId)).toBe('done');
    // the forced terminal announced its finished reason on the feed
    const nodeEvents = await harness.events(flowId, { type: 'lifecycle' });
    expect(nodeEvents.some(e => e.message === 'plan finished. Flow marked finished by a developer')).toBe(true);

    // the heal pass must NOT re-open the finished flow over the (now done)
    // node — `approved` would have been blocking, `done` is not
    await new Reconciler().reconcileFlowLifecycle();
    expect(await flowStatusOf(flowId)).toBe('done');
    expect(await harness.nodeStatus(flowId, 'plan')).toBe('done');
    const afterReconcile = await harness.events(flowId, { type: 'lifecycle' });
    expect(afterReconcile.some(e => e.message === FLOW_REOPENED_EVENT)).toBe(false);
  });
});

describe('FlowFinishService verdict', () => {
  test('a flow with a failed node (nothing running) closes failed', async () => {
    const flowId = await harness.seedInlineFlow(
      [
        { key: 'build', def: 'nt_build', trigger: { type: 'manual' } },
        { key: 'plan', def: 'nt_plan', trigger: { type: 'manual' } },
      ],
      []
    );
    await harness.setNodeForFixture(flowId, 'build', 'failed');

    await flowEngine.finish(flowId);

    expect(await flowStatusOf(flowId)).toBe('failed');
  });

  test('a flow with only done/skipped/pending nodes closes done, with the finished announcement', async () => {
    const flowId = await harness.seedInlineFlow(
      [
        { key: 'plan', def: 'nt_plan', trigger: { type: 'manual' } },
        { key: 'resolve', def: 'nt_resolve', trigger: { type: 'manual' } },
        { key: 'review', def: 'nt_review', trigger: { type: 'manual' } },
      ],
      []
    );
    await harness.setNodeOutputForFixture(flowId, 'resolve', 'done', { pushed: false });
    await harness.setNodeForFixture(flowId, 'review', 'skipped');

    await flowEngine.finish(flowId);

    expect(await flowStatusOf(flowId)).toBe('done');
    const events = await harness.events(flowId, { type: 'lifecycle' });
    expect(events.some(e => e.message === FLOW_FINISHED_EVENT)).toBe(true);
  });
});

describe('the finish action route', () => {
  test('the route accepts { action: "finish" } and closes the flow done', async () => {
    const flowId = await harness.seedInlineFlow(
      [
        { key: 'plan', def: 'nt_plan', trigger: { type: 'manual' } },
        { key: 'resolve', def: 'nt_resolve', trigger: { type: 'manual' } },
      ],
      []
    );
    await harness.setNodeOutputForFixture(flowId, 'resolve', 'done', { pushed: false });

    const res = await callAction(flowId, { action: FLOW_ACTION.FINISH });
    expect(res.status).toBe(200);

    expect(await flowStatusOf(flowId)).toBe('done');
  });

  test('the route maps the running-node refusal to a 409 conflict', async () => {
    const flowId = await harness.seedInlineFlow([{ key: 'build', def: 'nt_build', trigger: { type: 'manual' } }], []);
    await harness.setNodeForFixture(flowId, 'build', 'running');

    const res = await callAction(flowId, { action: FLOW_ACTION.FINISH });
    expect(res.status).toBe(409);
    expect(await flowStatusOf(flowId)).toBe(FLOW_STATUS.ACTIVE);
  });
});
