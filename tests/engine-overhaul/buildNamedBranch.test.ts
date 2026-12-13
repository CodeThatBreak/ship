/**
 * Named-branch builds and the chat hint (build-standalone-flows.md Phase 2 —
 * B2, C1–C4, C6, C8):
 *
 *  - the build chat rail's planless first turn answers the levers hint — no
 *    claim, no run, no 500 (B2; the flipped pinned-throw test lives in
 *    `chatFirstTurn.test.ts`).
 *  - `input.branchName` on a whole build selects the named branch fact's git
 *    ref: the agent starts from it, the finalizer records it (flows.mr_branch,
 *    output.branch, diff-artifact meta), and a missing/ref-less fact fails
 *    typed with the fact named (C1–C3, E2).
 *  - the mr_create payload carries the recorded `branchName` — the named-MR
 *    path upserts the branch row (mrUrl, mrIid, status approved) and reuses
 *    the branch's already-open CR instead of duplicating it (C4); the SDLC
 *    path's payload stays branchName-free (C6 pin).
 *  - recovery prefers the recorded input's `branchName` (re-resolved through
 *    the fact) over the agent-reported branch, and a ref-less fact during
 *    recovery falls back instead of crashing the loop (C8).
 *
 * Runs against the isolated dockerized Postgres test database
 * (AGENTS.md §1 — never a demo/real DB).
 */
import { testAll, testGet, testRun } from '@/tests/helpers/rawTestDb';
import { beforeAll, describe, expect, test } from 'vitest';
import { assignTestDatabase, resetTestDatabase } from '../helpers/testDatabase';
import { FlowHarness, until } from '../helpers/flowHarness';
import { registerFakeAgentPort } from '../helpers/fakeAgentPort';
import { registerFakeGitHost } from '../helpers/fakeGitHost';
import type { AgentRunResult } from '@/lib/engine/ports/agentPort/types/agentPort';

assignTestDatabase();

const { db } = await import('@/lib/db/app');
const { flowEngine } = await import('@/lib/engine/flowEngine');
const { templateStore } = await import('@/lib/engine/templates/templateStore');
const { NODE_KEYS } = await import('@/lib/engine/constants/nodeKeys');
const { NODE_STATUS } = await import('@/lib/engine/constants/nodeStatus');
const { branchStore } = await import('@/lib/engine/nodes/kinds/build/branchStore');
const { nodeSupport } = await import('@/lib/composition/container');
const { BUILD_CHAT_HINT } = await import('@/lib/engine/nodes/kinds/build/constants/chatHint');

const agent = registerFakeAgentPort(v => db.setSetting('default_harness', v));
const gitHost = registerFakeGitHost();
const harness = new FlowHarness({ db, flowEngine, templateStore });

beforeAll(resetTestDatabase);

const PLAN_TEXT = '# Named-branch plan\n\n1. Only';
// T14: this fixture seeds no plan_steps rows, so the truthful report is
// empty — a non-empty id would now (correctly) be rejected as unknown
const BUILD_FENCE = 'built and pushed\n\n```json build-progress\n{"completed":[]}\n```';

/**
 * plan (manual, never run) → build (auto): the plan upstream keeps the build
 * NON-entry-position (no J1 start at creation), and nothing runs until a test
 * drives the build stage with a `run_node`-style raw input.
 */
const seedPlanBuildFlow = (): Promise<string> =>
  harness.seedInlineFlow(
    [
      { key: 'plan', def: 'nt_plan', trigger: { type: 'manual' } },
      { key: 'build', def: 'nt_build', trigger: { type: 'auto' } },
    ],
    [{ from: 'plan', to: 'build' }]
  );

/** A lone manual build node (recovery fixtures need no chain and no run). */
const seedBuildOnlyFlow = (): Promise<string> =>
  harness.seedInlineFlow([{ key: 'build', def: 'nt_build', trigger: { type: 'manual' } }], []);

/** A plan artifact authored by the plan node (the C6 SDLC trigger's source). */
const seedPlanArtifact = async (flowId: string): Promise<void> => {
  const planNode = (await testGet<{ id: string }>(`SELECT id FROM nodes WHERE flow_id=$1 AND node_key='plan'`, flowId))
    ?.id;
  if (!planNode) throw new Error('fixture: no plan node row');
  await testRun(
    `INSERT INTO artifacts (id, node_id, flow_id, kind, version, content, meta, status, created_at)
     VALUES ($1,$2,$3,'plan',1,$4,NULL,'draft',$5)`,
    db.uid('art_'),
    planNode,
    flowId,
    PLAN_TEXT,
    db.now()
  );
};

const flowMrBranch = async (flowId: string): Promise<string | null> =>
  (await testGet<{ mrBranch: string | null }>(`SELECT mr_branch AS "mrBranch" FROM flows WHERE id=$1`, flowId))
    ?.mrBranch ?? null;

const mrIidOf = async (flowId: string): Promise<number | null> =>
  (await testGet<{ mrIid: number | null }>(`SELECT mr_iid AS "mrIid" FROM flows WHERE id=$1`, flowId))?.mrIid ?? null;

const mrCreateJob = async (flowId: string): Promise<{ status: string; payload: Record<string, unknown> } | null> =>
  (await testGet<{ status: string; payload: Record<string, unknown> }>(
    `SELECT status::text AS status, payload FROM jobs WHERE flow_id=$1 AND kind='mr_create'`,
    flowId
  )) ?? null;

const branchRow = async (
  flowId: string,
  name: string
): Promise<{ status: string; mrIid: number | null; mrUrl: string | null } | null> =>
  (await testGet<{ status: string; mrIid: number | null; mrUrl: string | null }>(
    `SELECT status::text AS status, mr_iid AS "mrIid", mr_url AS "mrUrl"
     FROM branches WHERE flow_id=$1 AND name=$2`,
    flowId,
    name
  )) ?? null;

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

const startCount = (): number => agent.calls.filter(c => c.kind === 'start').length;

/** Creates scoped to ONE source branch — background work from an earlier
 *  test's flow cannot pollute the count (the fake host's CR list is global). */
const createsForBranch = (branch: string): number =>
  gitHost.calls.filter(c => c.kind === 'createChangeRequest' && c.input.sourceBranch === branch).length;

/** A unique branch per test — the fake host's CR list is global by name. */
let branchCounter = 0;
const nextBranch = (): string => `feat/named_${++branchCounter}`;

/** Drive a whole build with `run_node`-style raw input through the engine's
 *  stage entry (the same containment path an edge activation uses). */
const runBuildWith = (flowId: string, input: Record<string, unknown>): Promise<void> =>
  flowEngine.startNodeStage(flowId, 'build', { rawInput: input });

describe('named-branch builds (build-standalone-flows.md C1–C3)', () => {
  test("C1: the whole build runs on the fact's git branch — agent start, recorded branch, output and diff meta", async () => {
    const flowId = await seedPlanBuildFlow();
    const branch = nextBranch();
    await branchStore.upsert(flowId, branch, { gitBranch: branch, status: 'pending' });

    agent.pushRun({ status: 'finished', result: BUILD_FENCE });
    await runBuildWith(flowId, { plan: PLAN_TEXT, branchName: branch });
    await until(
      async () => (await harness.nodeStatus(flowId, 'build')) === NODE_STATUS.DONE,
      'the named-branch build to finish done',
      15_000
    );

    // the agent started from the fact's git ref (cloud mode: the startingRef
    // the run handed the agent — computed builds get the default ref)
    const start = agent.calls.find(c => c.kind === 'start');
    if (!start || start.kind !== 'start') throw new Error('fixture: the build agent never started');
    expect(start.spec.startingRef).toBe(branch);

    // the finalizer recorded the NAMED branch: flows.mr_branch, output.branch
    // and the diff artifact's meta all carry it (the refine precedent)
    expect(await flowMrBranch(flowId)).toBe(branch);
    expect(await harness.nodeOutput(flowId, 'build')).toMatchObject({ branch });
    const diffMeta = await testGet<{ meta: { branch?: string } | null }>(
      `SELECT meta FROM artifacts WHERE flow_id=$1 AND kind='diff' ORDER BY version DESC LIMIT 1`,
      flowId
    );
    expect(diffMeta?.meta?.branch).toBe(branch);

    // the journaled creation followed the named row (C4's machinery, riding
    // the automatic gate-off sequence)
    await until(
      async () => (await mrCreateJob(flowId))?.status === 'done',
      'the named-branch mr_create job to complete',
      10_000
    );
  }, 30_000);

  test('C2: a ref-less branch fact fails typed with the fact named — no agent started', async () => {
    const flowId = await seedPlanBuildFlow();
    const branch = nextBranch();
    await branchStore.upsert(flowId, branch, {}); // no gitBranch — never established
    const startsBefore = startCount();

    await runBuildWith(flowId, { plan: PLAN_TEXT, branchName: branch });
    await until(
      async () => (await harness.nodeStatus(flowId, 'build')) === NODE_STATUS.FAILED,
      'the ref-less fact to fail the build',
      15_000
    );

    const errors = await harness.events(flowId, { type: 'error' });
    expect(errors.some(e => e.message.includes(`branch fact "${branch}" has no git branch`))).toBe(true);
    expect(startCount()).toBe(startsBefore);
  }, 30_000);

  test('C3: an unknown branch fact fails typed with the fact named — no agent started', async () => {
    const flowId = await seedPlanBuildFlow();
    const missing = nextBranch();
    const startsBefore = startCount();

    await runBuildWith(flowId, { plan: PLAN_TEXT, branchName: missing });
    await until(
      async () => (await harness.nodeStatus(flowId, 'build')) === NODE_STATUS.FAILED,
      'the unknown fact to fail the build',
      15_000
    );

    const errors = await harness.events(flowId, { type: 'error' });
    expect(errors.some(e => e.message.includes(`branch fact "${missing}" does not exist`))).toBe(true);
    expect(startCount()).toBe(startsBefore);
  }, 30_000);
});

describe('named-branch MR-create passthrough (build-standalone-flows.md C4)', () => {
  test('the payload carries the recorded branchName; the named row is upserted and an open CR is reused', async () => {
    const flowId = await seedPlanBuildFlow();
    const branch = nextBranch();
    await branchStore.upsert(flowId, branch, { gitBranch: branch, status: 'pending' });
    // the fake host already has an open CR on the branch — the existing-CR-first
    // lookup must REUSE it, never create a duplicate
    const crNumber = gitHost.addChangeRequest({ sourceBranch: branch, state: 'opened' });
    expect(createsForBranch(branch)).toBe(0);

    agent.pushRun({ status: 'finished', result: BUILD_FENCE });
    await runBuildWith(flowId, { plan: PLAN_TEXT, branchName: branch });
    await until(
      async () => (await harness.nodeStatus(flowId, 'build')) === NODE_STATUS.DONE,
      'the named-branch build to finish done',
      15_000
    );

    // the journaled payload carries the recorded branchName
    await until(async () => (await mrCreateJob(flowId)) != null, 'the mr_create job to be enqueued', 10_000);
    expect((await mrCreateJob(flowId))?.payload).toMatchObject({ branchName: branch });

    // the named-row path: the branch row is upserted with the EXISTING CR's
    // MR facts and status approved — no duplicate CR was created
    await until(
      async () => (await branchRow(flowId, branch))?.status === 'approved',
      'the named branch row to be upserted with the MR',
      10_000
    );
    const row = await branchRow(flowId, branch);
    expect(row?.mrIid).toBe(crNumber);
    expect(row?.mrUrl).toBe(`https://git.example.com/o/r/-/merge_requests/${crNumber}`);
    expect(createsForBranch(branch)).toBe(0);
    // the flow-level MR facts stay untouched on the named path
    expect(await mrIidOf(flowId)).toBeNull();
    expect((await mrCreateJob(flowId))?.status).toBe('done');
  }, 30_000);
});

describe('SDLC pin (build-standalone-flows.md C6)', () => {
  test("the SDLC path's recorded input carries branchName null and the payload omits the field", async () => {
    const flowId = await harness.seedSdlcFlow();
    const buildKey = await flowEngine.keyOfRole(flowId, NODE_KEYS.BUILD);
    if (!buildKey) throw new Error('expected a build node');
    await seedPlanArtifact(flowId);

    // drive the SDLC build stage directly (the plan edge never armed it — the
    // plan node was never run); the artifact trigger records branchName: null
    agent.pushRun({ status: 'finished', result: BUILD_FENCE });
    await harness.runStage(flowId, buildKey);
    await until(
      async () => (await harness.nodeStatus(flowId, buildKey)) === NODE_STATUS.AWAITING_APPROVAL,
      'the gate-on SDLC build to hold at awaiting_approval',
      15_000
    );
    expect(await recordedInput(flowId, buildKey)).toMatchObject({ branchName: null });

    // the approval door dispatches the journaled creation — the payload omits
    // branchName entirely (the SDLC byte-parity)
    await flowEngine.approvals.approveNode(flowId, buildKey);
    await until(
      async () => (await mrCreateJob(flowId))?.status === 'done',
      'the flow-level mr_create job to complete',
      15_000
    );
    const job = await mrCreateJob(flowId);
    if (!job) throw new Error('expected the mr_create job');
    expect(job.payload).not.toHaveProperty('branchName');
    expect(await mrIidOf(flowId)).not.toBeNull();

    // settle the gate's wait loop so the test ends without a live poller
    const mrIid = await mrIidOf(flowId);
    if (mrIid == null) throw new Error('expected a persisted MR');
    gitHost.setHeadPipeline(mrIid, 'success');
    await until(
      async () => (await harness.nodeStatus(flowId, NODE_KEYS.PIPELINE)) === NODE_STATUS.DONE,
      'the gate to go green',
      45_000
    );
  }, 60_000);
});

describe('recovery branch preference (build-standalone-flows.md C8)', () => {
  const seedOrphanedBuild = async (branchName: string, gitBranch: string | null): Promise<string> => {
    const flowId = await seedBuildOnlyFlow();
    await branchStore.upsert(flowId, branchName, gitBranch ? { gitBranch } : {});
    // the recorded input blob + a running node whose agent run was orphaned
    await testRun(
      `UPDATE nodes SET input=$1::jsonb, status='running' WHERE flow_id=$2 AND node_key='build'`,
      JSON.stringify({
        plan: PLAN_TEXT,
        prompt: null,
        promptIsBody: false,
        branchName,
        feedback: null,
        model: null,
      }),
      flowId
    );
    return flowId;
  };

  const recoverOrphan = async (flowId: string, result: AgentRunResult): Promise<void> => {
    type BuildNodeDef = import('@/lib/engine/nodes/kinds/build/buildNode').BuildNode;
    const def = (await flowEngine.defOf(flowId, 'build')) as unknown as BuildNodeDef;
    const node = await nodeSupport.nodeByKey(flowId, 'build');
    const ctx = await flowEngine.ctx(flowId);
    await def.recover(ctx, node, result, 'recovery test');
  };

  test("recover lands the flow branch on the named fact's git branch", async () => {
    const branch = nextBranch();
    // the fact's git ref differs from both the fact name and the agent's
    // report — the recorded preference must win over both
    const gitBranch = `${branch}-git`;
    const flowId = await seedOrphanedBuild(branch, gitBranch);

    await recoverOrphan(flowId, {
      status: 'finished',
      result: 'orphaned mid-run',
      git: { branches: [{ branch: 'agent/reported' }] },
    } as AgentRunResult);

    await until(
      async () => (await harness.nodeStatus(flowId, 'build')) === NODE_STATUS.DONE,
      'the orphaned build to be recovered done',
      10_000
    );
    expect(await flowMrBranch(flowId)).toBe(gitBranch);
    expect(await harness.nodeOutput(flowId, 'build')).toMatchObject({ branch: gitBranch });
  }, 15_000);

  test('a ref-less recorded fact does not crash recovery — the reported branch wins', async () => {
    const branch = nextBranch();
    const flowId = await seedOrphanedBuild(branch, null); // ref-less fact

    await recoverOrphan(flowId, {
      status: 'finished',
      result: 'orphaned mid-run',
      git: { branches: [{ branch: 'agent/reported' }] },
    } as AgentRunResult);

    await until(
      async () => (await harness.nodeStatus(flowId, 'build')) === NODE_STATUS.DONE,
      'the orphaned build to be recovered done',
      10_000
    );
    // the existing selection (reported branch) took over — the retry path's
    // guard is where the fact miss surfaces typed
    expect(await flowMrBranch(flowId)).toBe('agent/reported');
  }, 15_000);

  test('a recorded reply envelope replays the hold — waiting with the question, no branch state derived from a reply (R5)', async () => {
    const branch = nextBranch();
    const flowId = await seedOrphanedBuild(branch, `${branch}-git`);
    const QUESTION = 'should I base the build on the named branch?';

    await recoverOrphan(flowId, {
      status: 'finished',
      result: JSON.stringify({ reply: { message: QUESTION } }),
    });

    await until(
      async () => (await harness.nodeStatus(flowId, 'build')) === NODE_STATUS.WAITING,
      'the orphaned build to rest at waiting',
      10_000
    );
    // the agent asked instead of producing the diff — no branch/MR state was
    // derived from the reply text
    expect(await flowMrBranch(flowId)).toBeNull();
    expect(await harness.nodeOutput(flowId, 'build')).toBeNull();
    const buildNodeId = (
      await testGet<{ id: string }>(`SELECT id FROM nodes WHERE flow_id=$1 AND node_key='build'`, flowId)
    )?.id;
    if (!buildNodeId) throw new Error('fixture: no build node row');
    const artifact = await testGet<{ kind: string; content: string }>(
      `SELECT kind, content FROM artifacts WHERE node_id=$1 ORDER BY version DESC LIMIT 1`,
      buildNodeId
    );
    expect(artifact?.kind).toBe('input_request');
    expect(JSON.parse(artifact?.content ?? '')).toEqual({ message: QUESTION });
    expect(
      await testGet<{ role: string; thread: string | null; content: string }>(
        `SELECT role, thread, content FROM messages WHERE flow_id=$1`,
        flowId
      )
    ).toEqual({ role: 'assistant', thread: null, content: QUESTION });
    const lifecycle = await testAll<{ message: string }>(
      `SELECT message FROM events WHERE node_id=$1 AND type='lifecycle'`,
      buildNodeId
    );
    expect(lifecycle.some(e => e.message === 'Build asked the developer (recovery test)')).toBe(true);
  }, 15_000);
});

/** The hint constant is pinned here so the chat rail's B2 copy cannot drift
 *  from the levers the panel and the template editor actually offer. */
describe('chat hint (build-standalone-flows.md B2)', () => {
  test('BUILD_CHAT_HINT names the plan panel, the input_map and the panel plan input', () => {
    expect(BUILD_CHAT_HINT).toContain('Approve a plan');
    expect(BUILD_CHAT_HINT).toContain('input_map');
    expect(BUILD_CHAT_HINT).toContain('plan input');
  });
});
