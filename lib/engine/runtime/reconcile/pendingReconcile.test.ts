/**
 * T07 — the reconciler's `pending` row and the conditional pending
 * quiescence fence:
 *
 *  - a lost advance (crash between the upstream terminal and the edge walk,
 *    no journal intent survived) leaves the downstream auto node `pending`
 *    with a satisfied join — the reconciler re-drives it to a terminal
 *    without a manual RUN, past the recency window that protects the live
 *    paths' first attempt;
 *  - manual nodes are never auto-started (manual-entry templates stay
 *    dormant) and still complete;
 *  - `completeIfQuiescent` refuses a flow holding a startable `pending`
 *    node, but completes flows whose `pending` nodes are all dormant
 *    (manual, or join-unsatisfied behind a not-yet-run manual upstream).
 *
 * Fixtures place the upstream terminal directly (the crash window the
 * journals exist to close, with the journal itself lost) and never call
 * the advance the production path would have journaled.
 *
 * Runs against the isolated dockerized Postgres test database.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { assignTestDatabase, resetTestDatabase } from '../../../../tests/helpers/testDatabase';

assignTestDatabase();

const { db } = await import('../../../db/app');
const { flowEngine } = await import('../../flowEngine');
const { templateStore } = await import('../../templates/templateStore');
const { Reconciler } = await import('./reconciler');
const { FlowLifecycleAuthority } = await import('../flowLifecycle/flowLifecycleAuthority');
const { FlowHarness } = await import('../../../../tests/helpers/flowHarness');
const { registerFakeAgentPort } = await import('../../../../tests/helpers/fakeAgentPort');
const { testGet, testRun } = await import('../../../../tests/helpers/rawTestDb');

const harness = new FlowHarness({ db, flowEngine, templateStore });
const reconciler = new Reconciler();
const lifecycle = new FlowLifecycleAuthority(db, {
  hasStartablePendingNode: flowId => flowEngine.hasStartablePendingNode(flowId),
});

let agent: import('../../../../tests/helpers/fakeAgentPort').FakeAgentPort;
let fixtureCount = 0;

beforeAll(async () => {
  await resetTestDatabase();
  agent = registerFakeAgentPort(value => {
    void db.setSetting('default_harness', value);
  });
  await db.setSetting('default_harness', agent.harness);
});

/** A declarative agent node template the fake port can run to `done`. */
const seedAgentTemplateId = async (): Promise<string> => {
  fixtureCount += 1;
  const row = await templateStore.createNodeTemplate({
    key: `t07_pending_fixture_${fixtureCount}`,
    name: `T07 pending fixture ${fixtureCount}`,
    kind: 'agent',
    config: { mode: 'plan', prompt: 'Write the changelog', output: 'markdown' },
  });
  return row.id;
};

/** plan (manual) → changelog (auto, declarative agent) — the manual upstream
 *  keeps creation from starting the walk (J1) and consuming a scripted run. */
const seedPlanToAuto = async (): Promise<string> => {
  const defId = await seedAgentTemplateId();
  return harness.seedInlineFlow(
    [
      { key: 'plan', def: 'nt_plan', trigger: { type: 'manual' } },
      { key: 'changelog', def: defId, trigger: { type: 'auto' } },
    ],
    [{ from: 'plan', to: 'changelog' }]
  );
};

/** Age a node's row past the reconciler recency window (DB clock), as a
 *  long-stranded pending node would read. */
const backdateNode = async (flowId: string, nodeKey: string): Promise<void> => {
  await testRun(
    `UPDATE nodes SET updated_at = now() - interval '5 minutes' WHERE flow_id=$1 AND node_key=$2`,
    flowId,
    nodeKey
  );
};

const flowStatusOf = async (flowId: string): Promise<string> => {
  const row = await testGet<{ status: string }>(`SELECT status FROM flows WHERE id=$1`, flowId);
  if (!row) throw new Error(`test: no flow row for ${flowId}`);
  return row.status;
};

describe('PendingHandler — lost advance re-drive (T07)', () => {
  it('a pending auto node with a satisfied join is started by the reconciler, past the recency window', async () => {
    const flowId = await seedPlanToAuto();
    // the crash window: plan's terminal landed, the advance never did
    await harness.setNodeOutputForFixture(flowId, 'plan', 'done', {});
    expect(await harness.nodeStatus(flowId, 'changelog')).toBe('pending');

    // fresh row: the recency guard leaves the first attempt to the live paths
    await reconciler.reconcileFlow(flowId);
    expect(await harness.nodeStatus(flowId, 'changelog')).toBe('pending');

    agent.pushRun({ status: 'finished', result: '# changelog' });
    await backdateNode(flowId, 'changelog');
    await reconciler.reconcileFlow(flowId);

    expect(await harness.nodeStatus(flowId, 'changelog')).toBe('done');
  });

  it('a pending MANUAL node with a satisfied join is never auto-started', async () => {
    const flowId = await harness.seedInlineFlow(
      [
        { key: 'plan', def: 'nt_plan', trigger: { type: 'manual' } },
        { key: 'resolve', def: 'nt_resolve', trigger: { type: 'manual' } },
      ],
      [{ from: 'plan', to: 'resolve' }]
    );
    await harness.setNodeOutputForFixture(flowId, 'plan', 'done', {});
    await backdateNode(flowId, 'resolve');

    await reconciler.reconcileFlow(flowId);

    expect(await harness.nodeStatus(flowId, 'resolve')).toBe('pending');
  });

  it('a pending auto node whose join is unsatisfied is left pending', async () => {
    const flowId = await seedPlanToAuto();
    // plan never ran — the join cannot hold, the node must not start
    await backdateNode(flowId, 'changelog');

    await reconciler.reconcileFlow(flowId);

    expect(await harness.nodeStatus(flowId, 'changelog')).toBe('pending');
  });
});

describe('pending quiescence semantics (T07)', () => {
  it('a ready auto pending node blocks completion', async () => {
    const flowId = await seedPlanToAuto();
    await harness.setNodeOutputForFixture(flowId, 'plan', 'done', {});

    expect(await lifecycle.hasStartablePendingNode(flowId)).toBe(true);
    expect(await lifecycle.completeIfQuiescent(flowId)).toBe(false);
    expect(await flowStatusOf(flowId)).toBe('active');
  });

  it('a manual-entry flow (entry node pending, manual) still completes', async () => {
    const flowId = await harness.seedInlineFlow([{ key: 'plan', def: 'nt_plan', trigger: { type: 'manual' } }], []);

    expect(await lifecycle.hasStartablePendingNode(flowId)).toBe(false);
    expect(await lifecycle.completeIfQuiescent(flowId)).toBe(true);
    expect(await flowStatusOf(flowId)).toBe('done');
    // the entry node never ran — completion is the dormant-manual semantics
    expect(await harness.nodeStatus(flowId, 'plan')).toBe('pending');
  });

  it('an auto node behind a never-run manual upstream is dormant, not blocking', async () => {
    const flowId = await seedPlanToAuto();
    // plan stayed pending: changelog's join is unsatisfied, so it is not
    // startable work — the flow completes exactly like a manual-entry flow
    expect(await lifecycle.hasStartablePendingNode(flowId)).toBe(false);
    expect(await lifecycle.completeIfQuiescent(flowId)).toBe(true);
    expect(await flowStatusOf(flowId)).toBe('done');
  });
});
