/**
 * Gateless MR-create and the build planner's plan levers
 * (build-standalone-flows.md Phase 1 — D1/D4, A1/A2, E1):
 *
 *  - a gateless template (no pipeline gate node) still creates its flow-level
 *    MR: `mrCreateSequence` enqueues `mr_create` with null gate/review keys,
 *    `advanceFrom` finds no edge, and the flow stays `active` with the MR
 *    polled — the old `no pipeline gate node` throw would have died inside
 *    the BgRunner as a nodeless error event and let the DoneHandler revert
 *    the finished build to `failed` forever (D1).
 *  - the build trigger's plan levers: the plan-node artifact (the SDLC read)
 *    and the build instance's `input_map.plan` fallback for plan-less
 *    templates — with the artifact ALWAYS winning over the map (A1, trade-off
 *    1), and an entry-position auto build materializing from the map at flow
 *    creation (A2/J1).
 *  - the exhausted commit-fix path on a gateless build ends in the typed
 *    `mr_failed` event naming the Retry lever — no approval wording (D4).
 *
 * Runs against the isolated dockerized Postgres test database
 * (AGENTS.md §1 — never a demo/real DB).
 */
import { testGet, testRun } from '@/tests/helpers/rawTestDb';
import { beforeAll, describe, expect, test } from 'vitest';
import { assignTestDatabase, resetTestDatabase } from '../helpers/testDatabase';
import { FlowHarness, until } from '../helpers/flowHarness';
import { registerFakeAgentPort } from '../helpers/fakeAgentPort';
import { registerFakeGitHost, type FakeGitHost } from '../helpers/fakeGitHost';
import { expectTransitionsDeclared } from '../helpers/transitionLogAssert';

assignTestDatabase();

const { db } = await import('@/lib/db/app');
const { flowEngine } = await import('@/lib/engine/flowEngine');
const { templateStore } = await import('@/lib/engine/templates/templateStore');
const { NODE_STATUS } = await import('@/lib/engine/constants/nodeStatus');
const { CommitError } = await import('@/lib/engine/nodes/kinds/mergeRequest/mergeRequestExports');

const agent = registerFakeAgentPort(v => db.setSetting('default_harness', v));
const gitHost = registerFakeGitHost();
const harness = new FlowHarness({ db, flowEngine, templateStore });

beforeAll(resetTestDatabase);

// T14: this fixture seeds no plan_steps rows — the truthful report is empty
const BUILD_FENCE = 'built and pushed\n\n```json build-progress\n{"completed":[]}\n```';

const FIX_RESULT = {
  status: 'finished' as const,
  result: 'fixed the hooks and re-pushed',
  git: { branches: [{ branch: 'b1' }] },
};

const ARTIFACT_PLAN = '# Artifact plan\n\n1. Only';
const MAPPED_PLAN = 'Plan fed by the template input_map';

/** The throw Phase 1 removed — asserted ABSENT from every feed (D1). */
const GATE_THROW = 'this flow template has no pipeline gate node';

/**
 * plan (manual) → build (auto, approval off) — the SDLC loop minus the
 * pipeline gate, review and resolve. The build is NOT entry-position, so
 * nothing starts at creation; tests drive the build stage directly.
 */
const seedGatelessPlanBuildFlow = (): Promise<string> =>
  harness.seedInlineFlow(
    [
      { key: 'plan', def: 'nt_plan', trigger: { type: 'manual' } },
      { key: 'build', def: 'nt_build', trigger: { type: 'auto' } },
    ],
    [{ from: 'plan', to: 'build' }]
  );

/**
 * A gate-off build node (manual, so the J1 walk never starts it) with an
 * upstream plan node holding the fixture artifact — the commit-fix refine's
 * no-agent fallback reads the SAME nodeType-filtered plan (A9's unified
 * read), so a plan-type node must exist for it.
 */
const seedManualBuildFlow = (): Promise<string> =>
  harness.seedInlineFlow(
    [
      { key: 'plan', def: 'nt_plan', trigger: { type: 'manual' } },
      { key: 'build', def: 'nt_build', trigger: { type: 'manual' } },
    ],
    []
  );

/** A plan artifact authored by the plan node (the A9-filtered read's shape). */
const seedPlanArtifact = async (flowId: string, content = ARTIFACT_PLAN): Promise<void> => {
  const planNode = await testGet<{ id: string }>(`SELECT id FROM nodes WHERE flow_id=$1 AND node_key='plan'`, flowId);
  if (!planNode) throw new Error('fixture: no plan node row');
  await testRun(
    `INSERT INTO artifacts (id, node_id, flow_id, kind, version, content, meta, status, created_at)
     VALUES ($1,$2,$3,'plan',1,$4,NULL,'draft',$5)`,
    db.uid('art_'),
    planNode.id,
    flowId,
    content,
    db.now()
  );
};

const flowRow = async (flowId: string): Promise<{ status: string; mrIid: number | null; mrUrl: string | null }> => {
  const row = await testGet<{ status: string; mrIid: number | null; mrUrl: string | null }>(
    `SELECT status, mr_iid AS "mrIid", mr_url AS "mrUrl" FROM flows WHERE id=$1`,
    flowId
  );
  if (!row) throw new Error('fixture: no flow row');
  return row;
};

/** The recorded input blob the run persisted on the node row (retry fidelity). */
const recordedInput = async (flowId: string, nodeKey: string): Promise<Record<string, unknown>> => {
  const row = await testGet<{ input: unknown }>(
    `SELECT input FROM nodes WHERE flow_id=$1 AND node_key=$2`,
    flowId,
    nodeKey
  );
  if (!row) throw new Error(`fixture: no node row for ${flowId}/${nodeKey}`);
  if (row.input == null) throw new Error('fixture: the node carries no recorded input blob');
  // the jsonb column comes back already parsed — shape-check, never re-parse
  const parsed: unknown = typeof row.input === 'string' ? JSON.parse(row.input) : row.input;
  if (parsed == null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('fixture: the recorded input blob is not an object');
  }
  return parsed as Record<string, unknown>;
};

const createCallCount = (): number => gitHost.calls.filter(c => c.kind === 'createChangeRequest').length;

/** Script the fake host's create: every call is a hook rejection (CommitError). */
const rejectAllCreates = (host: FakeGitHost): (() => void) => {
  const client = (
    host as unknown as {
      client: { createChangeRequest: (input: unknown) => Promise<never> };
    }
  ).client;
  const real = client.createChangeRequest.bind(client) as (input: unknown) => Promise<never>;
  client.createChangeRequest = () =>
    Promise.reject(new CommitError('push rejected for branch b1', 'pre-receive hook declined'));
  return () => {
    client.createChangeRequest = real as typeof client.createChangeRequest;
  };
};

/** A unique branch per test — the fake host's CR list is global by name. */
let branchCounter = 0;
const nextBranch = (): string => `b1_gateless_${++branchCounter}`;

const expectNoGateThrow = async (flowId: string): Promise<void> => {
  const events = await harness.events(flowId);
  expect(events.some(e => e.message.includes(GATE_THROW))).toBe(false);
};

describe('gateless MR-create (build-standalone-flows.md D1/D4)', () => {
  test('a gateless artifact-fed build creates the flow-level MR and the flow stays active', async () => {
    const flowId = await seedGatelessPlanBuildFlow();
    await seedPlanArtifact(flowId);

    // drive the build stage directly (the plan edge never armed it — the
    // plan node is manual and was never run)
    agent.pushRun({ status: 'finished', result: BUILD_FENCE });
    await harness.runStage(flowId, 'build');
    await until(
      async () => (await harness.nodeStatus(flowId, 'build')) === NODE_STATUS.DONE,
      'the gateless build to finish done',
      15_000
    );

    // the afterSuccess effect reached the journaled creation — the old throw
    // would have killed it with a nodeless error event and left no MR
    await until(() => createCallCount() > 0, 'the MR creation on the fake host', 10_000);
    await until(
      async () => (await flowRow(flowId)).mrIid != null && (await flowRow(flowId)).mrUrl != null,
      'the flow MR row (mr_iid + mr_url) to persist'
    );

    // no downstream edge → the advance walks nothing; the flow keeps its MR
    // covered by the poller and stays active
    const flow = await flowRow(flowId);
    expect(flow.status).toBe('active');
    expect(await harness.nodeStatus(flowId, 'build')).toBe(NODE_STATUS.DONE);
    await expectNoGateThrow(flowId);
    expectTransitionsDeclared(flowEngine.transitions, flowId);
  }, 30_000);

  test('the input_map plan fallback feeds an entry-position auto build at flow creation (A2)', async () => {
    // build-only template, auto entry, NO plan node anywhere: the J1 walk
    // starts the build at creation (no autoStart delivery) and the planner
    // materializes the run from the mapped plan
    agent.pushRun({ status: 'finished', result: BUILD_FENCE });
    const flowId = await harness.seedInlineFlow(
      [
        {
          key: 'build',
          def: 'nt_build',
          trigger: { type: 'auto' },
          inputMap: { plan: `"${MAPPED_PLAN}"` },
        },
      ],
      []
    );

    await until(
      async () => (await harness.nodeStatus(flowId, 'build')) === NODE_STATUS.DONE,
      'the map-fed entry build to run to done at creation',
      15_000
    );

    // the build agent started and the run's recorded input carries the plan
    // the run actually used (the A1 tripwire)
    expect(agent.calls.some(c => c.kind === 'start')).toBe(true);
    expect(await recordedInput(flowId, 'build')).toMatchObject({ plan: MAPPED_PLAN });

    // the gateless posture holds on the map-fed path too: MR created, flow
    // active, no gate-throw event
    await until(() => createCallCount() > 0, 'the MR creation on the fake host', 10_000);
    await until(async () => (await flowRow(flowId)).mrIid != null, 'the flow MR row to persist');
    expect((await flowRow(flowId)).status).toBe('active');
    await expectNoGateThrow(flowId);
    expectTransitionsDeclared(flowEngine.transitions, flowId);
  }, 30_000);

  test('A1 pin: the plan-node artifact wins over input_map (trade-off 1)', async () => {
    // both sources present — the artifact read is the trigger path's answer,
    // the map must never override it
    const flowId = await seedGatelessPlanBuildFlow();
    await seedPlanArtifact(flowId);

    agent.pushRun({ status: 'finished', result: BUILD_FENCE });
    await harness.runStage(flowId, 'build');
    await until(
      async () => (await harness.nodeStatus(flowId, 'build')) === NODE_STATUS.DONE,
      'the artifact-fed build to finish done',
      15_000
    );

    const input = await recordedInput(flowId, 'build');
    expect(input.plan).toBe(ARTIFACT_PLAN);
    expect(input.plan).not.toBe(MAPPED_PLAN);
  }, 30_000);

  test('exhausted commit-fix on a gateless build fails with the typed mr_failed event naming the retry (D4)', async () => {
    const flowId = await seedManualBuildFlow();
    const buildNodeId = (
      await testGet<{ id: string }>(`SELECT id FROM nodes WHERE flow_id=$1 AND node_key='build'`, flowId)
    )?.id;
    if (!buildNodeId) throw new Error('fixture: no build node row');
    await seedPlanArtifact(flowId);
    const branch = nextBranch();
    await testRun(`UPDATE flows SET mr_branch=$1 WHERE id=$2`, branch, flowId);
    // budget 1: the fix attempt runs, then the second rejection exhausts
    await testRun(
      `UPDATE nodes SET config=$1::jsonb WHERE flow_id=$2 AND node_key='build'`,
      JSON.stringify({ max_commit_fix_attempts: 1 }),
      flowId
    );
    await harness.setNodeForFixture(flowId, 'build', NODE_STATUS.DONE);

    const restore = rejectAllCreates(gitHost); // every create is a hook rejection
    try {
      agent.drainQueue();
      agent.pushRun(FIX_RESULT);
      flowEngine.chain.mrCreateSequence(flowId, 'build');
      await until(
        async () => (await harness.nodeStatus(flowId, 'build')) === NODE_STATUS.FAILED,
        'the exhausted commit-fix to fail the build',
        15_000
      );
      expect(await harness.nodeStatus(flowId, 'build')).toBe(NODE_STATUS.FAILED);

      // gate-off wording: the approval affordance is gone, Retry is the path
      const mrFailed = await harness.events(flowId, { type: 'mr_failed' });
      expect(mrFailed.length).toBe(1);
      expect(mrFailed[0]?.message).toContain('MR creation failed');
      expect(mrFailed[0]?.message).toContain('retry');
      expect(mrFailed[0]?.message).not.toContain('Approve');

      // the gateless flow keeps its active status — only the NODE failed
      expect((await flowRow(flowId)).status).toBe('active');
      await expectNoGateThrow(flowId);

      // the journal recorded the outcome as a NORMAL terminal
      const job = await testGet<{ status: string; dedupKey: string | null }>(
        `SELECT status, dedup_key AS "dedupKey" FROM jobs WHERE flow_id=$1 AND kind='mr_create'`,
        flowId
      );
      expect(job?.status).toBe('done');
      expect(job?.dedupKey).toBeNull();
      expectTransitionsDeclared(flowEngine.transitions, flowId);
    } finally {
      restore();
      agent.drainQueue();
    }
  }, 30_000);
});
