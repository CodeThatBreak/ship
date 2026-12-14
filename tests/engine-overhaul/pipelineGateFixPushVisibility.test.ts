/**
 * F9 fix-push visibility (pipeline-external-watch.md §F, case F9): after a
 * fix run, the durable progress holds `fixWaitStart` + the fixed pipeline id
 * in `fixedIds` while the loop waits for the push's NEW head pipeline. The
 * MR head sha is the discriminator: when the push never landed, the sha is
 * unchanged, so the OLD (already-fixed) pipeline is the `ok` head — its id
 * is in `fixedIds`. The grace end in that state emits the explicit event
 * `fix run N did not move the MR head — its push may have failed` before the
 * next decision; a NEW head (id not in fixedIds) emits nothing.
 *
 * Driven like `pipelineGateMrState.test.ts`: durable progress seeded, the
 * gate claimed `running`, `recover()` re-enters the loop.
 *
 * Runs against the isolated dockerized Postgres test database
 * (AGENTS.md §1 — never a demo/real DB).
 */
import { testGet, testRun } from '@/tests/helpers/rawTestDb';
import { beforeAll, describe, expect, test } from 'vitest';
import { assignTestDatabase, resetTestDatabase } from '../helpers/testDatabase';
import { FlowHarness, until } from '../helpers/flowHarness';
import { registerFakeAgentPort } from '../helpers/fakeAgentPort';
import { registerFakeGitHost } from '../helpers/fakeGitHost';

assignTestDatabase();

const { db } = await import('@/lib/db/app');
const { flowEngine } = await import('@/lib/engine/flowEngine');
const { templateStore } = await import('@/lib/engine/templates/templateStore');
const { nodeRegistry } = await import('@/lib/engine/nodes/registry');

const agent = registerFakeAgentPort(v => db.setSetting('default_harness', v));
const gitHost = registerFakeGitHost();
const harness = new FlowHarness({ db, flowEngine, templateStore });

beforeAll(resetTestDatabase);

/** The fix runs this suite never reaches are scripted anyway (harness hygiene). */
agent.pushRun({ status: 'finished', result: 'fix ran' });

/** Put the gate node in `running` (the resumed/recovered gate's starting point). */
const claimGate = async (flowId: string): Promise<import('@/lib/db/rows').NodeRow> => {
  await testRun(
    `UPDATE nodes SET status='running', attempt_id='att_gate_fixpush' WHERE flow_id=$1 AND node_key='pipeline'`,
    flowId
  );
  const node = await testGet<import('@/lib/db/rows').NodeRow>(
    `SELECT * FROM nodes WHERE flow_id=$1 AND node_key='pipeline'`,
    flowId
  );
  if (!node) throw new Error('no pipeline node row');
  return node;
};

/** Seed the durable gate progress a fix episode persisted (mid-grace). */
const seedGateProgress = async (
  node: import('@/lib/db/rows').NodeRow,
  flowId: string,
  progress: Record<string, unknown>
): Promise<void> => {
  const id = `art_gate_fixpush_${node.id}`;
  await testRun(
    `INSERT INTO artifacts (id,node_id,flow_id,kind,version,content,meta,status,created_at)
     VALUES ($1,$2,$3,'gate_progress',1,$4,$5::jsonb,'draft',$6)`,
    id,
    node.id,
    flowId,
    JSON.stringify(progress),
    JSON.stringify(progress),
    db.now()
  );
};

/** The pipeline def + engine ctx for a flow (the def.recover driving pattern). */
const gateDef = async (flowId: string) => {
  const graph = await harness.graphForFlow(flowId);
  const spec = graph?.byKey.get('pipeline');
  if (!spec) throw new Error('expected a pipeline node');
  const def = await nodeRegistry.resolve(spec.defKey, 'pipeline');
  const ctx = await flowEngine.ctx(flowId);
  return { def, ctx };
};

/** Durable progress after fix run 1: watched the head, fixed it, grace
 *  window armed, watching for the push's new head. T16: the F9 event fires
 *  at grace END (a head still inside fixedIds no longer clears the grace
 *  early), so the seed sits just past the 2-minute grace — the moment the
 *  loop decides the push may not have landed. */
const midGraceProgress = (headId: number) => ({
  watchedId: null,
  lastSeen: `${headId}:failed`,
  fixedIds: [headId],
  triggerAttempted: false,
  fixWaitStart: Date.now() - 2 * 60_000 - 5_000, // just past the grace window
  manualPlays: {},
  fixes: 1,
  deadlineAt: Date.now() + 60_000,
});

describe('F9 grace-expiry event (pipeline-external-watch.md §F9)', () => {
  test("a grace end while the still-head pipeline is one we already fixed emits 'fix run N did not move the MR head' before the next decision", async () => {
    // the push never landed: the head sha is unchanged, so the OLD (fixed)
    // pipeline is the `ok` head — its id is in fixedIds
    const mrNumber = gitHost.addChangeRequest({ sourceBranch: 'devflow/ovh-f9-no-move' });
    const headId = gitHost.setHeadPipeline(mrNumber, 'failed');
    const flowId = await harness.seedSdlcFlow();
    await testRun(`UPDATE flows SET mr_iid=$1, mr_branch=$2 WHERE id=$3`, mrNumber, 'devflow/ovh-f9-no-move', flowId);
    // budget 1: after the event the loop's next decision is the loud
    // budget-exhausted terminal — no fix agent run is needed
    await testRun(
      `UPDATE nodes SET config=$1::jsonb WHERE flow_id=$2 AND node_key='pipeline'`,
      JSON.stringify({ max_fix_attempts: 1, poll_interval_sec: 1 }),
      flowId
    );
    const node = await claimGate(flowId);
    await seedGateProgress(node, flowId, midGraceProgress(headId));

    const { def, ctx } = await gateDef(flowId);
    const recovery = await def.recover(ctx, node, { status: 'finished', result: '' }, 'server restarted mid-grace');
    expect(recovery).toEqual({ kind: 'recovered' });

    const events = await harness.events(flowId, { nodeKey: 'pipeline' });
    const eventIdx = events.findIndex(
      e => e.message === `fix run 1 did not move the MR head. Its push may have failed`
    );
    expect(eventIdx).toBeGreaterThanOrEqual(0);
    // BEFORE the next decision: the budget-exhausted terminal follows it
    const terminalIdx = events.findIndex(e =>
      e.message.startsWith(`pipeline #${headId} still failing after 1 fix run(s)`)
    );
    expect(terminalIdx).toBeGreaterThan(eventIdx);
    expect(await harness.nodeStatus(flowId, 'pipeline')).toBe('failed');
  }, 15_000);

  test('a grace end because a NEW head appeared (id not in fixedIds) emits nothing — the push landed', async () => {
    const mrNumber = gitHost.addChangeRequest({ sourceBranch: 'devflow/ovh-f9-new-head' });
    const headId = gitHost.setHeadPipeline(mrNumber, 'failed');
    const flowId = await harness.seedSdlcFlow();
    await testRun(`UPDATE flows SET mr_iid=$1, mr_branch=$2 WHERE id=$3`, mrNumber, 'devflow/ovh-f9-new-head', flowId);
    await testRun(
      `UPDATE nodes SET config=$1::jsonb WHERE flow_id=$2 AND node_key='pipeline'`,
      JSON.stringify({ poll_interval_sec: 1 }),
      flowId
    );
    const node = await claimGate(flowId);
    await seedGateProgress(node, flowId, midGraceProgress(headId));

    // simulate the fix push landing: the MR head sha moved and a NEW head
    // pipeline exists for it (classified current, id NOT in fixedIds)
    const cr = gitHost.changeRequests.get(mrNumber);
    if (!cr) throw new Error('no CR row');
    cr.sha = `sha_moved_${mrNumber}`;
    const newHeadId = gitHost.setHeadPipeline(mrNumber, 'success');
    expect(newHeadId).not.toBe(headId);

    const { def, ctx } = await gateDef(flowId);
    const recovery = await def.recover(ctx, node, { status: 'finished', result: '' }, 'server restarted mid-grace');
    expect(recovery).toEqual({ kind: 'recovered' });

    // the gate followed the new head to green — no F9 event, ever
    await until(
      async () => (await harness.nodeStatus(flowId, 'pipeline')) === 'done',
      'the gate to finish green',
      10_000
    );
    const events = await harness.events(flowId, { nodeKey: 'pipeline' });
    expect(events.some(e => e.message.includes('did not move the MR head'))).toBe(false);
  }, 15_000);
});
