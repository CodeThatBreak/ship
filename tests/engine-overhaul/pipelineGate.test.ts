/**
 * The pipeline gate's terminal output always satisfies its declared schema —
 * and a restart mid-wait resumes the gate from durable progress (engine
 * overhaul step 05; the step-00 red markers are flipped).
 *
 * The deadline-timeout terminal publishes a FULLY-POPULATED `PipelineOutput`
 * (the old `output ?? {}` — a bare `{}` violating the schema when no head
 * pipeline was ever seen — is gone).
 *
 * Watch mode (`max_fix_attempts: 0`, pipeline-external-watch.md §E): the
 * gate observes and reports — every terminal publishes `done` with the
 * honest pipeline status and `watchOnly: true`, the chain advances through
 * the normal `afterSuccess` machinery, and no fix run ever starts. A budget
 * ≥ 1 keeps the blocking behavior (the exhaustion regression pin).
 *
 * Restart mid-wait: the gate's `fixes`/`manualPlays`/`lastSeen`/deadline
 * persist as Zod-validated `gate_progress` artifact meta, and `recover()`
 * re-enters the wait from that snapshot — the budget is NOT re-spent.
 *
 * Runs against the isolated dockerized Postgres test database
 * (AGENTS.md §1 — never a demo/real DB).
 */
import { testAll, testGet, testRun } from '@/tests/helpers/rawTestDb';
import { beforeAll, describe, expect, test, vi } from 'vitest';
import { assignTestDatabase, resetTestDatabase } from '../helpers/testDatabase';
import { FlowHarness, until } from '../helpers/flowHarness';
import { registerFakeAgentPort } from '../helpers/fakeAgentPort';
import { registerFakeGitHost } from '../helpers/fakeGitHost';

assignTestDatabase();

const { db } = await import('@/lib/db/app');
const { flowEngine } = await import('@/lib/engine/flowEngine');
const { templateStore } = await import('@/lib/engine/templates/templateStore');
const { nodeRegistry } = await import('@/lib/engine/nodes/registry');
const { NODE_KEYS } = await import('@/lib/engine/constants/nodeKeys');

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

/** A review agent result — the pushed run the watch-mode advance consumes. */
const REVIEW_COMMENTS = JSON.stringify([{ file: 'a.ts', line: 3, body: 'nit: rename this' }]);

/** Put the gate node in `running` (a mid-wait crash leaves it there). */
const claimGate = async (flowId: string): Promise<import('@/lib/db/rows').NodeRow> => {
  await testRun(
    `UPDATE nodes SET status='running', attempt_id='att_gate_resume' WHERE flow_id=$1 AND node_key='pipeline'`,
    flowId
  );
  const node = await testGet<import('@/lib/db/rows').NodeRow>(
    `SELECT * FROM nodes WHERE flow_id=$1 AND node_key='pipeline'`,
    flowId
  );
  if (!node) throw new Error('no pipeline node row');
  return node;
};

describe('pipeline gate terminal output is schema-valid', () => {
  test('a new gate episode clears the previous published output before waiting', async () => {
    const flowId = await harness.seedSdlcFlow();
    await testRun(
      `UPDATE nodes SET output=$1::jsonb WHERE flow_id=$2 AND node_key='pipeline'`,
      JSON.stringify({ pipelineId: 7, status: 'success', fixes: 0 }),
      flowId
    );
    const graph = await harness.graphForFlow(flowId);
    const spec = graph?.byKey.get('pipeline');
    if (!spec) throw new Error('expected a pipeline node');
    const def = await nodeRegistry.resolve(spec.defKey, 'pipeline');
    const ctx = await flowEngine.ctx(flowId);
    const { GateWaitLoop } = await import('@/lib/engine/nodes/kinds/pipeline/gateWaitLoop');
    const wait = vi.spyOn(GateWaitLoop.prototype, 'run').mockRejectedValueOnce(new Error('stop before the first poll'));

    try {
      await expect(def.run(ctx, GATE_INPUT, {})).rejects.toThrow('stop before the first poll');
      expect(await harness.nodeOutput(flowId, 'pipeline')).toBeNull();
    } finally {
      wait.mockRestore();
    }
  }, 15_000);

  test('a stale MR head cannot complete the gate with the previously watched green pipeline', async () => {
    const mrNumber = gitHost.addChangeRequest({ sourceBranch: 'devflow/ovh-stale-head', sha: 'sha_old' });
    const headId = gitHost.setHeadPipeline(mrNumber, 'success');
    const mr = gitHost.changeRequests.get(mrNumber);
    if (!mr) throw new Error('expected fake merge request');
    mr.sha = 'sha_new';

    const flowId = await harness.seedSdlcFlow();
    await testRun(`UPDATE flows SET mr_iid=$1, mr_branch=$2 WHERE id=$3`, mrNumber, 'devflow/ovh-stale-head', flowId);
    const node = await claimGate(flowId);
    const progress = {
      watchedId: headId,
      lastSeen: `${headId}:success`,
      fixedIds: [],
      triggerAttempted: true,
      fixWaitStart: null,
      manualPlays: {},
      fixes: 0,
      deadlineAt: Date.now() - 1_000,
    };
    await testRun(
      `INSERT INTO artifacts (id,node_id,flow_id,kind,version,content,meta,status,created_at)
       VALUES ('art_gate_stale_head',$1,$2,'gate_progress',1,$3,$4::jsonb,'draft',$5)`,
      node.id,
      flowId,
      JSON.stringify(progress),
      JSON.stringify(progress),
      db.now()
    );
    const graph = await harness.graphForFlow(flowId);
    const spec = graph?.byKey.get('pipeline');
    if (!spec) throw new Error('expected a pipeline node');
    const def = await nodeRegistry.resolve(spec.defKey, 'pipeline');
    const ctx = await flowEngine.ctx(flowId);

    const recovery = await def.recover(ctx, node, { status: 'finished', result: '' }, 'server restarted mid-wait');
    expect(recovery).toEqual({ kind: 'recovered' });
    expect(await harness.nodeStatus(flowId, 'pipeline')).toBe('failed');
    expect(await harness.nodeOutput(flowId, 'pipeline')).toMatchObject({ timedOut: true });
  }, 15_000);

  test('recovery reports invalid config as manual instead of starting an unvalidated wait', async () => {
    const flowId = await harness.seedSdlcFlow();
    const node = await claimGate(flowId);
    const progress = {
      watchedId: null,
      lastSeen: null,
      fixedIds: [],
      triggerAttempted: false,
      fixWaitStart: null,
      manualPlays: {},
      fixes: 0,
      deadlineAt: Date.now() + 60_000,
    };
    await testRun(
      `INSERT INTO artifacts (id,node_id,flow_id,kind,version,content,meta,status,created_at)
       VALUES ('art_gate_invalid_config',$1,$2,'gate_progress',1,$3,$4::jsonb,'draft',$5)`,
      node.id,
      flowId,
      JSON.stringify(progress),
      JSON.stringify(progress),
      db.now()
    );
    await testRun(
      `UPDATE nodes SET config=$1::jsonb WHERE flow_id=$2 AND node_key='pipeline'`,
      JSON.stringify({ poll_interval_sec: 0 }),
      flowId
    );
    const graph = await harness.graphForFlow(flowId);
    const spec = graph?.byKey.get('pipeline');
    if (!spec) throw new Error('expected a pipeline node');
    const def = await nodeRegistry.resolve(spec.defKey, 'pipeline');
    const ctx = await flowEngine.ctx(flowId);

    const recovery = await def.recover(ctx, node, { status: 'finished', result: '' }, 'server restarted mid-wait');
    expect(recovery.kind).toBe('manual');
    if (recovery.kind !== 'manual') throw new Error('expected manual recovery');
    expect(recovery.reason).toContain('pipeline config is invalid');
    expect(recovery.reason).toContain('poll_interval_sec');
  }, 15_000);

  test('deadline timeout with no head pipeline blocks on a non-zero budget — a schema-valid PipelineOutput', async () => {
    const flowId = await harness.seedSdlcFlow();
    // an MR number no test's fake host MR uses — the head lookup fails (no
    // pipeline ever seen), which is the point of the blocking deadline
    await testRun(`UPDATE flows SET mr_iid=$1, mr_branch=$2 WHERE id=$3`, 4242, 'devflow/ovh-gate', flowId);
    await claimGate(flowId);

    const graph = await harness.graphForFlow(flowId);
    const spec = graph?.byKey.get('pipeline');
    if (!spec) throw new Error('expected a pipeline node');
    const def = await nodeRegistry.resolve(spec.defKey, 'pipeline');
    const ctx = await flowEngine.ctx(flowId);

    // drive the gate's run directly with a zero-length deadline: it times out
    // immediately having never seen a head pipeline — the blocking deadline
    // (budget ≥ 1) stays a failed terminal, and the terminal output
    // satisfies PipelineOutput (pipelineId null + status "unknown", not {})
    const { PipelineOutput } = await import('@/lib/engine/nodes/kinds/pipeline/schema');
    const outcome = await def.run(ctx, GATE_INPUT, { gate_timeout_min: 0, poll_interval_sec: 0, max_fix_attempts: 1 });
    expect(() => PipelineOutput.parse(outcome.output)).not.toThrow();
    expect(outcome.status).toBe('failed');
    expect(outcome.output).toMatchObject({ pipelineId: null, timedOut: true });
  }, 15_000);

  test('restart mid-wait resumes the gate from durable progress — the fix budget is not re-spent', async () => {
    const mrNumber = gitHost.addChangeRequest({ sourceBranch: 'devflow/ovh-gate-resume' });
    const headId = gitHost.setHeadPipeline(mrNumber, 'failed');
    const flowId = await harness.seedSdlcFlow();
    await testRun(`UPDATE flows SET mr_iid=$1, mr_branch=$2 WHERE id=$3`, mrNumber, 'devflow/ovh-gate-resume', flowId);
    const node = await claimGate(flowId);

    // the fake host holds a FAILING head pipeline the crashed run already spent
    // its fix budget on (fixes = 3 = the default max_fix_attempts)
    // the durable progress a crashed wait persisted (Zod-validated on read)
    const progress = {
      watchedId: headId,
      lastSeen: `${headId}:failed`,
      fixedIds: [7],
      triggerAttempted: false,
      fixWaitStart: null,
      manualPlays: {},
      fixes: 3,
      deadlineAt: Date.now() + 60_000,
    };
    await testRun(
      `INSERT INTO artifacts (id,node_id,flow_id,kind,version,content,meta,status,created_at)
       VALUES ('art_gate_resume',$1,$2,'gate_progress',1,$3,$4::jsonb,'draft',$5)`,
      node.id,
      flowId,
      JSON.stringify(progress),
      JSON.stringify(progress),
      db.now()
    );

    const graph = await harness.graphForFlow(flowId);
    const spec = graph?.byKey.get('pipeline');
    if (!spec) throw new Error('expected a pipeline node');
    const def = await nodeRegistry.resolve(spec.defKey, 'pipeline');
    const ctx = await flowEngine.ctx(flowId);

    // recover() re-enters the wait from the snapshot: the watched pipeline is
    // failed and the budget is spent — the resumed loop fails immediately
    // WITHOUT running another fix agent
    const recovery = await def.recover(ctx, node, { status: 'finished', result: '' }, 'server restarted mid-wait');
    expect(recovery).toEqual({ kind: 'recovered' });

    expect(await harness.nodeStatus(flowId, 'pipeline')).toBe('failed');
    // the durable budget was honored: no new fix-agent run was spent
    expect(gitHost.calls.some(c => c.kind === 'playJob')).toBe(false);
    const events = await testAll<{ message: string }>(
      `SELECT message FROM events WHERE flow_id=$1 AND message LIKE '%still failing after 3 fix run(s)%'`,
      flowId
    );
    expect(events.length).toBeGreaterThan(0);
  }, 15_000);

  test('budget > 1: an already-fixed failed head is never re-fixed after the grace (T16)', async () => {
    const mrNumber = gitHost.addChangeRequest({ sourceBranch: 'devflow/ovh-gate-budget-gt1' });
    const headId = gitHost.setHeadPipeline(mrNumber, 'failed');
    const flowId = await harness.seedSdlcFlow();
    await testRun(`UPDATE flows SET mr_iid=$1, mr_branch=$2 WHERE id=$3`, mrNumber, 'devflow/ovh-gate-budget-gt1', flowId);
    await testRun(
      `UPDATE nodes SET config=$1::jsonb WHERE flow_id=$2 AND node_key='pipeline'`,
      JSON.stringify({ max_fix_attempts: 3, poll_interval_sec: 1 }),
      flowId
    );
    const node = await claimGate(flowId);

    // the crashed episode already spent fix 1 on this head and its grace has
    // expired, with budget to spare — the pre-T16 loop cleared the grace on
    // the first poll where the head existed and spent fix 2 on the SAME id
    const progress = {
      watchedId: null,
      lastSeen: `${headId}:failed`,
      fixedIds: [headId],
      triggerAttempted: false,
      fixWaitStart: Date.now() - 2 * 60_000 - 5_000,
      manualPlays: {},
      fixes: 1,
      deadlineAt: Date.now() + 60_000,
    };
    await testRun(
      `INSERT INTO artifacts (id,node_id,flow_id,kind,version,content,meta,status,created_at)
       VALUES ('art_gate_budget_gt1',$1,$2,'gate_progress',1,$3,$4::jsonb,'draft',$5)`,
      node.id,
      flowId,
      JSON.stringify(progress),
      JSON.stringify(progress),
      db.now()
    );
    // scripted so a regression that re-fixes produces a visible fix artifact
    agent.pushRun({ status: 'finished', result: 'should never run' });

    const graph = await harness.graphForFlow(flowId);
    const spec = graph?.byKey.get('pipeline');
    if (!spec) throw new Error('expected a pipeline node');
    const def = await nodeRegistry.resolve(spec.defKey, 'pipeline');
    const ctx = await flowEngine.ctx(flowId);

    // bounded recovery (T16): one poll, no terminal (the fixed head is
    // dropped, a fresh pipeline is triggered) → manual, and NO second fix
    // was spent on the already-fixed pipeline despite budget remaining
    const recovery = await def.recover(ctx, node, { status: 'finished', result: '' }, 'server restarted mid-grace');
    expect(recovery.kind).toBe('manual');
    const fixArtifacts = await testAll<{ id: string }>(
      `SELECT id FROM artifacts WHERE flow_id=$1 AND kind='fix'`,
      flowId
    );
    expect(fixArtifacts).toHaveLength(0);
    const events = await harness.events(flowId, { nodeKey: 'pipeline' });
    expect(events.some(e => e.message.includes('did not move the MR head'))).toBe(true);
    agent.drainQueue(); // the scripted fix outcome must not leak into later tests
  }, 15_000);

  test('restart mid-wait with a green watched pipeline resumes straight to done', async () => {
    const mrNumber = gitHost.addChangeRequest({ sourceBranch: 'devflow/ovh-gate-green' });
    const headId = gitHost.setHeadPipeline(mrNumber, 'success');
    const flowId = await harness.seedSdlcFlow();
    await testRun(`UPDATE flows SET mr_iid=$1, mr_branch=$2 WHERE id=$3`, mrNumber, 'devflow/ovh-gate-green', flowId);
    const node = await claimGate(flowId);

    const progress = {
      watchedId: headId,
      lastSeen: `${headId}:running`,
      fixedIds: [],
      triggerAttempted: false,
      fixWaitStart: null,
      manualPlays: {},
      fixes: 0,
      deadlineAt: Date.now() + 60_000,
    };
    await testRun(
      `INSERT INTO artifacts (id,node_id,flow_id,kind,version,content,meta,status,created_at)
       VALUES ('art_gate_green',$1,$2,'gate_progress',1,$3,$4::jsonb,'draft',$5)`,
      node.id,
      flowId,
      JSON.stringify(progress),
      JSON.stringify(progress),
      db.now()
    );

    const graph = await harness.graphForFlow(flowId);
    const spec = graph?.byKey.get('pipeline');
    if (!spec) throw new Error('expected a pipeline node');
    const def = await nodeRegistry.resolve(spec.defKey, 'pipeline');
    const ctx = await flowEngine.ctx(flowId);

    const recovery = await def.recover(ctx, node, { status: 'finished', result: '' }, 'server restarted mid-wait');
    expect(recovery).toEqual({ kind: 'recovered' });
    expect(await harness.nodeStatus(flowId, 'pipeline')).toBe('done');
    const out = await harness.nodeOutput(flowId, 'pipeline');
    expect(out).toMatchObject({ pipelineId: headId, status: 'success' });
  }, 15_000);
});

describe('watch mode (max_fix_attempts: 0 — pipeline-external-watch.md §E)', () => {
  /**
   * E2 through the real engine: a red head pipeline is recorded as `done`
   * with the honest status, the E2 event copy names the watch-only stance,
   * no fix run ever starts, and the chain advances through the normal
   * `afterSuccess` → `advanceFrom` machinery (gate → review).
   */
  test('a failed head pipeline is recorded (done) and the chain advances — no fix run starts', async () => {
    const mrNumber = gitHost.addChangeRequest({ sourceBranch: 'devflow/ovh-watch-failed' });
    const headId = gitHost.setHeadPipeline(mrNumber, 'failed');
    const flowId = await harness.seedSdlcFlow();
    await testRun(`UPDATE flows SET mr_iid=$1, mr_branch=$2 WHERE id=$3`, mrNumber, 'devflow/ovh-watch-failed', flowId);
    // watch-mode config on the flow's gate node (the merged per-flow snapshot)
    await testRun(
      `UPDATE nodes SET config=$1::jsonb WHERE flow_id=$2 AND node_key='pipeline'`,
      JSON.stringify({ max_fix_attempts: 0 }),
      flowId
    );

    // the gate's afterSuccess advance starts review — script its outcome
    // BEFORE the gate finishes (the sdlcHappyPath precedent)
    agent.pushRun({ status: 'finished', result: REVIEW_COMMENTS });

    await harness.runStage(flowId, 'pipeline');

    await until(
      async () => (await harness.nodeStatus(flowId, 'pipeline')) === 'done',
      'the watch-mode gate to publish done',
      10_000
    );
    const out = await harness.nodeOutput(flowId, 'pipeline');
    expect(out).toMatchObject({ pipelineId: headId, status: 'failed', fixes: 0, watchOnly: true });

    // E2's copy: the feed carries the watch-only stance, never a green gate
    const events = await harness.events(flowId, { nodeKey: 'pipeline' });
    expect(events.some(e => e.message.includes('failed. Watch Mode recorded the status and continued'))).toBe(true);

    // no fix run ever started — no fix artifact was persisted
    const fixArtifacts = await testAll<{ id: string }>(
      `SELECT id FROM artifacts WHERE flow_id=$1 AND kind='fix'`,
      flowId
    );
    expect(fixArtifacts).toHaveLength(0);

    // the chain advanced: review ran to done on the honest recorded status
    const reviewKey = await flowEngine.keyOfRole(flowId, NODE_KEYS.REVIEW);
    if (!reviewKey) throw new Error('expected a review node');
    await until(
      async () => (await harness.nodeStatus(flowId, reviewKey)) === 'done',
      'review to finish after the watch-mode advance',
      10_000
    );
    expect(await harness.nodeStatus(flowId, reviewKey)).toBe('done');
  }, 15_000);

  test('E1: a green head pipeline finishes done with watchOnly in its output', async () => {
    const mrNumber = gitHost.addChangeRequest({ sourceBranch: 'devflow/ovh-watch-green' });
    const headId = gitHost.setHeadPipeline(mrNumber, 'success');
    const flowId = await harness.seedSdlcFlow();
    await testRun(`UPDATE flows SET mr_iid=$1, mr_branch=$2 WHERE id=$3`, mrNumber, 'devflow/ovh-watch-green', flowId);
    await claimGate(flowId);

    const graph = await harness.graphForFlow(flowId);
    const spec = graph?.byKey.get('pipeline');
    if (!spec) throw new Error('expected a pipeline node');
    const def = await nodeRegistry.resolve(spec.defKey, 'pipeline');
    const ctx = await flowEngine.ctx(flowId);

    const { PipelineOutput } = await import('@/lib/engine/nodes/kinds/pipeline/schema');
    const outcome = await def.run(ctx, GATE_INPUT, { max_fix_attempts: 0, poll_interval_sec: 0 });
    expect(() => PipelineOutput.parse(outcome.output)).not.toThrow();
    expect(outcome.status).toBe('done');
    expect(await harness.nodeStatus(flowId, 'pipeline')).toBe('done');
    expect(outcome.output).toMatchObject({ pipelineId: headId, status: 'success', fixes: 0, watchOnly: true });
  }, 15_000);

  test('E3: a canceled head pipeline finishes done with the status recorded', async () => {
    const mrNumber = gitHost.addChangeRequest({ sourceBranch: 'devflow/ovh-watch-canceled' });
    const headId = gitHost.setHeadPipeline(mrNumber, 'canceled');
    const flowId = await harness.seedSdlcFlow();
    await testRun(
      `UPDATE flows SET mr_iid=$1, mr_branch=$2 WHERE id=$3`,
      mrNumber,
      'devflow/ovh-watch-canceled',
      flowId
    );
    await claimGate(flowId);

    const graph = await harness.graphForFlow(flowId);
    const spec = graph?.byKey.get('pipeline');
    if (!spec) throw new Error('expected a pipeline node');
    const def = await nodeRegistry.resolve(spec.defKey, 'pipeline');
    const ctx = await flowEngine.ctx(flowId);

    const { PipelineOutput } = await import('@/lib/engine/nodes/kinds/pipeline/schema');
    const outcome = await def.run(ctx, GATE_INPUT, { max_fix_attempts: 0, poll_interval_sec: 0 });
    expect(() => PipelineOutput.parse(outcome.output)).not.toThrow();
    expect(outcome.status).toBe('done');
    expect(await harness.nodeStatus(flowId, 'pipeline')).toBe('done');
    expect(outcome.output).toMatchObject({ pipelineId: headId, status: 'canceled', fixes: 0, watchOnly: true });
  }, 15_000);

  test('E4: the watch-mode deadline publishes done (timedOut + watchOnly) instead of blocking', async () => {
    const flowId = await harness.seedSdlcFlow();
    // an MR number no test's fake host MR uses — no head pipeline is ever seen
    await testRun(`UPDATE flows SET mr_iid=$1, mr_branch=$2 WHERE id=$3`, 4243, 'devflow/ovh-watch-deadline', flowId);
    await claimGate(flowId);

    const graph = await harness.graphForFlow(flowId);
    const spec = graph?.byKey.get('pipeline');
    if (!spec) throw new Error('expected a pipeline node');
    const def = await nodeRegistry.resolve(spec.defKey, 'pipeline');
    const ctx = await flowEngine.ctx(flowId);

    // zero-length deadline, no head pipeline ever seen: the watch-mode
    // deadline publishes the unknown-status shape and advances, while the
    // non-watch deadline above stays a blocking failed terminal
    const { PipelineOutput } = await import('@/lib/engine/nodes/kinds/pipeline/schema');
    const outcome = await def.run(ctx, GATE_INPUT, { gate_timeout_min: 0, poll_interval_sec: 0, max_fix_attempts: 0 });
    expect(() => PipelineOutput.parse(outcome.output)).not.toThrow();
    expect(outcome.status).toBe('done');
    expect(await harness.nodeStatus(flowId, 'pipeline')).toBe('done');
    expect(outcome.output).toMatchObject({ pipelineId: null, status: 'unknown', timedOut: true, watchOnly: true });
  }, 15_000);
});
