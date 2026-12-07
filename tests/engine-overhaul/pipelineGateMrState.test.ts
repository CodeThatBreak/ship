/**
 * The G4 MR-state terminal (pipeline-external-watch.md §G4): a merged/closed
 * MR releases the gate. The CR the head lookup already fetches carries
 * `state`; classified each cycle BEFORE the supersede, fix, and auto-trigger
 * machinery, a merged/closed MR publishes a terminal `done` carrying the
 * LAST-SEEN pipeline status (from durable `progress.lastSeen` — the same
 * parse the deadline terminal uses) plus the `mrState` output field — a
 * merged MR never gets an engine-triggered pipeline and never deadlines
 * (trade-off #4: a still-running pipeline at merge time is not followed; the
 * MR state wins).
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

const GATE_INPUT = {
  branchName: null,
  pipelineId: null,
  message: null,
  model: null,
  prompt: null,
  promptIsBody: false,
};

/** A review agent result — the pushed run the gate's afterSuccess advance consumes. */
const REVIEW_COMMENTS = JSON.stringify([{ file: 'a.ts', line: 3, body: 'nit: rename this' }]);

/** Put the gate node in `running` (the resumed/recovered gate's starting point). */
const claimGate = async (flowId: string): Promise<import('@/lib/db/rows').NodeRow> => {
  await testRun(
    `UPDATE nodes SET status='running', attempt_id='att_gate_mr_state' WHERE flow_id=$1 AND node_key='pipeline'`,
    flowId
  );
  const node = await testGet<import('@/lib/db/rows').NodeRow>(
    `SELECT * FROM nodes WHERE flow_id=$1 AND node_key='pipeline'`,
    flowId
  );
  if (!node) throw new Error('no pipeline node row');
  return node;
};

/** Seed the durable gate progress a previous episode persisted (lastSeen included). */
const seedGateProgress = async (
  node: import('@/lib/db/rows').NodeRow,
  flowId: string,
  progress: Record<string, unknown>
): Promise<void> => {
  const id = `art_gate_mr_state_${node.id}`;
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

/** The pipeline def + engine ctx for a flow (the def.run/recover driving pattern). */
const gateDef = async (flowId: string) => {
  const graph = await harness.graphForFlow(flowId);
  const spec = graph?.byKey.get('pipeline');
  if (!spec) throw new Error('expected a pipeline node');
  const def = await nodeRegistry.resolve(spec.defKey, 'pipeline');
  const ctx = await flowEngine.ctx(flowId);
  return { def, ctx };
};

/** True when the host-slice since `before` contains an engine-triggered pipeline. */
const triggeredSince = (before: number): boolean =>
  gitHost.calls.slice(before).some(c => c.kind === 'createCRPipeline' || c.kind === 'createPipeline');

describe('G4 MR-state terminal (pipeline-external-watch.md §G4)', () => {
  test('a merged MR with no head pipeline releases done BEFORE any auto-trigger — the host never sees a triggered pipeline', async () => {
    // the sharp G4 pin: without the state check this run would walk straight
    // into the auto-trigger branch (no head pipeline → triggerPipeline)
    const mrNumber = gitHost.addChangeRequest({ sourceBranch: 'devflow/ovh-g4-merged-early', state: 'merged' });
    const flowId = await harness.seedSdlcFlow();
    await testRun(
      `UPDATE flows SET mr_iid=$1, mr_branch=$2 WHERE id=$3`,
      mrNumber,
      'devflow/ovh-g4-merged-early',
      flowId
    );
    await claimGate(flowId);

    const { def, ctx } = await gateDef(flowId);
    const { PipelineOutput } = await import('@/lib/engine/nodes/kinds/pipeline/schema');
    const before = gitHost.calls.length;
    const outcome = await def.run(ctx, GATE_INPUT, { max_fix_attempts: 1, poll_interval_sec: 1 });

    expect(() => PipelineOutput.parse(outcome.output)).not.toThrow();
    expect(outcome.status).toBe('done');
    // nothing was ever seen — the last-seen parse publishes the honest
    // unknown shape (never the current head pipeline: there is none)
    expect(outcome.output).toMatchObject({ pipelineId: null, status: 'unknown', mrState: 'merged', fixes: 0 });
    expect(await harness.nodeStatus(flowId, 'pipeline')).toBe('done');
    // the G4 pin, ordered before the trigger branch: no engine-triggered pipeline
    expect(triggeredSince(before)).toBe(false);
  }, 15_000);

  test('a merged MR releases a resumed gate with the LAST-SEEN status from durable progress — the running head pipeline is not followed', async () => {
    const mrNumber = gitHost.addChangeRequest({ sourceBranch: 'devflow/ovh-g4-merged-resume' });
    const headId = gitHost.setHeadPipeline(mrNumber, 'running');
    gitHost.mergeMr(mrNumber); // merged mid-wait, before the resumed run re-enters
    const flowId = await harness.seedSdlcFlow();
    await testRun(
      `UPDATE flows SET mr_iid=$1, mr_branch=$2 WHERE id=$3`,
      mrNumber,
      'devflow/ovh-g4-merged-resume',
      flowId
    );
    const node = await claimGate(flowId);

    // a prior episode already saw the pipeline running — durable progress
    await seedGateProgress(node, flowId, {
      watchedId: headId,
      lastSeen: `${headId}:running`,
      fixedIds: [],
      triggerAttempted: false,
      fixWaitStart: null,
      manualPlays: {},
      fixes: 0,
      deadlineAt: Date.now() + 60_000,
    });

    const { def, ctx } = await gateDef(flowId);
    const { PipelineOutput } = await import('@/lib/engine/nodes/kinds/pipeline/schema');
    const before = gitHost.calls.length;
    const recovery = await def.recover(ctx, node, { status: 'finished', result: '' }, 'server restarted mid-wait');
    expect(recovery).toEqual({ kind: 'recovered' });

    expect(await harness.nodeStatus(flowId, 'pipeline')).toBe('done');
    const out = await harness.nodeOutput(flowId, 'pipeline');
    expect(() => PipelineOutput.parse(out)).not.toThrow();
    // trade-off #4: the head pipeline is still running — NOT followed; the
    // last-seen status from progress.lastSeen wins (the deadline-terminal parse)
    expect(out).toMatchObject({ pipelineId: headId, status: 'running', mrState: 'merged', fixes: 0 });
    expect(triggeredSince(before)).toBe(false);
  }, 15_000);

  test("a closed MR releases a resumed gate done with mrState 'closed' and the last-seen status", async () => {
    const mrNumber = gitHost.addChangeRequest({ sourceBranch: 'devflow/ovh-g4-closed', state: 'closed' });
    const headId = gitHost.setHeadPipeline(mrNumber, 'failed');
    const flowId = await harness.seedSdlcFlow();
    await testRun(`UPDATE flows SET mr_iid=$1, mr_branch=$2 WHERE id=$3`, mrNumber, 'devflow/ovh-g4-closed', flowId);
    const node = await claimGate(flowId);

    await seedGateProgress(node, flowId, {
      watchedId: headId,
      lastSeen: `${headId}:failed`,
      fixedIds: [],
      triggerAttempted: false,
      fixWaitStart: null,
      manualPlays: {},
      fixes: 1,
      deadlineAt: Date.now() + 60_000,
    });

    const { def, ctx } = await gateDef(flowId);
    const { PipelineOutput } = await import('@/lib/engine/nodes/kinds/pipeline/schema');
    const before = gitHost.calls.length;
    const recovery = await def.recover(ctx, node, { status: 'finished', result: '' }, 'server restarted mid-wait');
    expect(recovery).toEqual({ kind: 'recovered' });

    expect(await harness.nodeStatus(flowId, 'pipeline')).toBe('done');
    const out = await harness.nodeOutput(flowId, 'pipeline');
    expect(() => PipelineOutput.parse(out)).not.toThrow();
    expect(out).toMatchObject({ pipelineId: headId, status: 'failed', mrState: 'closed', fixes: 1 });
    expect(triggeredSince(before)).toBe(false);
  }, 15_000);

  test('watch mode + merged MR: done with watchOnly AND mrState (the composed watch shape)', async () => {
    const mrNumber = gitHost.addChangeRequest({ sourceBranch: 'devflow/ovh-g4-watch-merged', state: 'merged' });
    const headId = gitHost.setHeadPipeline(mrNumber, 'running');
    const flowId = await harness.seedSdlcFlow();
    await testRun(
      `UPDATE flows SET mr_iid=$1, mr_branch=$2 WHERE id=$3`,
      mrNumber,
      'devflow/ovh-g4-watch-merged',
      flowId
    );
    await testRun(
      `UPDATE nodes SET config=$1::jsonb WHERE flow_id=$2 AND node_key='pipeline'`,
      JSON.stringify({ max_fix_attempts: 0 }),
      flowId
    );
    const node = await claimGate(flowId);

    await seedGateProgress(node, flowId, {
      watchedId: headId,
      lastSeen: `${headId}:running`,
      fixedIds: [],
      triggerAttempted: false,
      fixWaitStart: null,
      manualPlays: {},
      fixes: 0,
      deadlineAt: Date.now() + 60_000,
    });

    const { def, ctx } = await gateDef(flowId);
    const { PipelineOutput } = await import('@/lib/engine/nodes/kinds/pipeline/schema');
    // recover() re-enters the SAME loop from durable progress — the watch-mode
    // config rides the node row (the merged per-flow snapshot)
    const recovery = await def.recover(ctx, node, { status: 'finished', result: '' }, 'server restarted mid-wait');
    expect(recovery).toEqual({ kind: 'recovered' });
    expect(await harness.nodeStatus(flowId, 'pipeline')).toBe('done');
    const out = await harness.nodeOutput(flowId, 'pipeline');
    expect(() => PipelineOutput.parse(out)).not.toThrow();
    expect(out).toMatchObject({ pipelineId: headId, status: 'running', mrState: 'merged', fixes: 0, watchOnly: true });
  }, 15_000);

  test('merged MID-WAIT: a gate already running on an open MR releases with the event on the next cycle (engine-driven)', async () => {
    const mrNumber = gitHost.addChangeRequest({ sourceBranch: 'devflow/ovh-g4-midwait' });
    const headId = gitHost.setHeadPipeline(mrNumber, 'running');
    const flowId = await harness.seedSdlcFlow();
    await testRun(`UPDATE flows SET mr_iid=$1, mr_branch=$2 WHERE id=$3`, mrNumber, 'devflow/ovh-g4-midwait', flowId);
    // gate-mode config with a 1s poll so the merge lands mid-wait
    await testRun(
      `UPDATE nodes SET config=$1::jsonb WHERE flow_id=$2 AND node_key='pipeline'`,
      JSON.stringify({ max_fix_attempts: 1, poll_interval_sec: 1 }),
      flowId
    );

    // the gate's afterSuccess advance starts review — script its outcome
    agent.pushRun({ status: 'finished', result: REVIEW_COMMENTS });

    const before = gitHost.calls.length;
    // the stage runs in flight — the gate polls until the release
    const stage = harness.runStage(flowId, 'pipeline');
    // first cycle: the gate recorded the running pipeline
    await until(
      async () =>
        (await harness.events(flowId, { nodeKey: 'pipeline' })).some(e => e.message === `pipeline #${headId}: running`),
      'the gate to record the running head pipeline',
      10_000
    );

    gitHost.mergeMr(mrNumber); // merged MID-WAIT — the next cycle releases

    await stage;
    await until(
      async () => (await harness.nodeStatus(flowId, 'pipeline')) === 'done',
      'the gate to release on the merged MR',
      10_000
    );
    const out = await harness.nodeOutput(flowId, 'pipeline');
    expect(out).toMatchObject({ pipelineId: headId, status: 'running', mrState: 'merged', fixes: 0 });

    // the release event names the merge/close and that the gate releases
    const events = await harness.events(flowId, { nodeKey: 'pipeline' });
    expect(
      events.some(e => e.message === `MR !${mrNumber} was merged — the gate releases with the recorded pipeline status`)
    ).toBe(true);

    // a merged MR is never engine-triggered, never deadlined (the G4 pin)
    expect(triggeredSince(before)).toBe(false);
  }, 30_000);
});
