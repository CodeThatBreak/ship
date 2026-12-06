/**
 * J1 — entry-position auto-start in `flowFactory.create`
 * (pipeline-external-watch.md: the "Standalone auto-start" decision + §J1):
 * a template whose ENTRY-position nodes (no incoming `next` edges — loop
 * edges do not disqualify, the `armEntryCommentWaits` rule) are auto or
 * debounced-comments starts the walk at creation — no `autoStart` delivery
 * required. One condition, two beneficiaries: the gate-only template's auto
 * gate runs at creation, and the resolve-only template's listener finally
 * arms for UI-created flows (resolve-external-branch.md B1's UI-create half).
 * All-manual entries stay quiet, and the built-in SDLC template is unchanged
 * (its entry plan node is manual; its auto pipeline node is not
 * entry-position). An entry node carrying the approval gate
 * (`wait_for_approval`) RUNS and holds after publishing — the documented
 * approval-Start semantics change (node-trigger-approval-split plan §5/§8).
 *
 *
 * Runs against the isolated dockerized Postgres test database
 * (AGENTS.md §1 — never a demo/real DB).
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { assignTestDatabase, resetTestDatabase } from '../helpers/testDatabase';

assignTestDatabase();

const { db } = await import('@/lib/db/app');
const { flowEngine } = await import('@/lib/engine/flowEngine');
const { templateStore } = await import('@/lib/engine/templates/templateStore');
const { FlowHarness, until } = await import('../helpers/flowHarness');
const { registerFakeGitHost } = await import('../helpers/fakeGitHost');

const gitHost = registerFakeGitHost();
const harness = new FlowHarness({ db, flowEngine, templateStore });

beforeAll(resetTestDatabase);

const readNode = async (flowId: string, nodeKey: string): Promise<{ status: string; waitUntil: Date | null }> => {
  const row = (
    await db.prisma.$queryRawUnsafe<{ status: string; waitUntil: Date | null }[]>(
      `SELECT status, wait_until AS "waitUntil" FROM nodes WHERE flow_id=$1 AND node_key=$2`,
      flowId,
      nodeKey
    )
  )[0];
  if (!row) throw new Error(`test: no node row for ${flowId}/${nodeKey}`);
  return row;
};

/** Let a wrongly-started walk settle before pinning "nothing ran". */
const settle = async (): Promise<void> => {
  await new Promise(r => setTimeout(r, 50));
};

describe('J1 — the gate-only template starts its gate at flow creation (UI path, no autoStart)', () => {
  it('the entry auto gate leaves pending: it adopts the named branch, arms the loop and polls', async () => {
    const mrNumber = gitHost.addChangeRequest({ sourceBranch: 'devflow/ovh-j1-standalone' });
    const headId = gitHost.setHeadPipeline(mrNumber, 'running');
    const flowId = await harness.seedInlineFlow(
      [
        {
          key: 'pipeline',
          def: 'nt_pipeline',
          trigger: { type: 'auto' },
          // the J3 template inputMap attach lever feeds the run input's
          // branchName (a JSONata string literal — no payload needed)
          inputMap: { branchName: '"devflow/ovh-j1-standalone"' },
          // watch-mode budget: the gate observes and polls, never fixes
          config: { max_fix_attempts: 0, poll_interval_sec: 1 },
        },
      ],
      []
    );

    // the gate resolved the named branch and records the head pipeline —
    // both a beat after the claim, so poll for the record
    await until(
      async () =>
        (await harness.nodeStatus(flowId, 'pipeline')) === 'running' &&
        (await harness.events(flowId, { nodeKey: 'pipeline' })).some(e => e.message === `pipeline #${headId}: running`),
      'the gate to start its wait loop and record the head pipeline',
      10_000
    );
    expect((await readNode(flowId, 'pipeline')).status).toBe('running');
    const flowEvents = await harness.events(flowId);
    expect(
      flowEvents.some(e => e.message.startsWith(`Change request adopted for branch devflow/ovh-j1-standalone`))
    ).toBe(true);

    // end the wait loop quietly (G1 — the cancel exits the poll cycle)
    await flowEngine.cancelNode(flowId, 'pipeline');
    await until(
      async () => (await harness.nodeStatus(flowId, 'pipeline')) !== 'running',
      'the gate loop to exit after the cancel',
      10_000
    );
  }, 20_000);

  it('a loop edge into the auto gate does NOT disqualify it (the armEntryCommentWaits rule)', async () => {
    const mrNumber = gitHost.addChangeRequest({ sourceBranch: 'devflow/ovh-j1-loop' });
    gitHost.setHeadPipeline(mrNumber, 'running');
    const flowId = await harness.seedInlineFlow(
      [
        {
          key: 'pipeline',
          def: 'nt_pipeline',
          trigger: { type: 'auto' },
          inputMap: { branchName: '"devflow/ovh-j1-loop"' },
          config: { max_fix_attempts: 0, poll_interval_sec: 1 },
        },
        { key: 'resolve', def: 'nt_resolve', trigger: { type: 'debounced', minutes: 5, wait_for: 'comments' } },
      ],
      [
        { from: 'pipeline', to: 'resolve', kind: 'next' },
        { from: 'resolve', to: 'pipeline', kind: 'loop' },
      ]
    );

    await until(
      async () => (await harness.nodeStatus(flowId, 'pipeline')) === 'running',
      'the loop-edged gate to start at creation',
      10_000
    );
    // the resolve behind a next edge was NOT armed — it is not entry-position
    expect((await readNode(flowId, 'resolve')).status).toBe('pending');

    await flowEngine.cancelNode(flowId, 'pipeline');
    await until(
      async () => (await harness.nodeStatus(flowId, 'pipeline')) !== 'running',
      'the gate loop to exit after the cancel',
      10_000
    );
  }, 20_000);
});

describe('J1/B1 shared regression — the resolve-only template arms at creation (UI path, no autoStart)', () => {
  it('the entry debounced-comments listener holds waiting with a stamped window', async () => {
    const flowId = await harness.seedInlineFlow(
      [{ key: 'resolve', def: 'nt_resolve', trigger: { type: 'debounced', minutes: 10, wait_for: 'comments' } }],
      []
    );

    await until(async () => (await readNode(flowId, 'resolve')).status === 'waiting', 'the resolve listener to arm');
    const row = await readNode(flowId, 'resolve');
    expect(row.status).toBe('waiting');
    if (!row.waitUntil) throw new Error('expected the armed listener to carry a wait_until deadline');
    expect(row.waitUntil.getTime()).toBeGreaterThan(Date.now());
    // the listener only holds the quiet window — no run started
    expect(flowEngine.transitions.records(flowId).filter(r => r.key === 'resumeWait')).toHaveLength(0);
  }, 15_000);
});

describe('J1 negative pins', () => {
  it('a template whose entry nodes are all manual does NOT auto-start', async () => {
    const flowId = await harness.seedInlineFlow(
      [
        { key: 'plan', def: 'nt_plan', trigger: { type: 'manual' } },
        { key: 'build', def: 'nt_build', trigger: { type: 'manual' } },
      ],
      []
    );
    await settle();
    expect(await harness.nodeStatus(flowId, 'plan')).toBe('pending');
    expect(await harness.nodeStatus(flowId, 'build')).toBe('pending');
    expect(flowEngine.transitions.records(flowId)).toHaveLength(0);
  });

  it('an entry node carrying the approval gate starts (runs to its hold) — the documented approval-Start semantics change', async () => {
    const flowId = await harness.seedInlineFlow(
      [{ key: 'start', def: 'nt_start', trigger: { type: 'auto', wait_for_approval: true } }],
      []
    );
    await until(
      async () => (await harness.nodeStatus(flowId, 'start')) === 'awaiting_approval',
      'the gated entry to run and hold',
      10_000
    );
    expect(await harness.nodeStatus(flowId, 'start')).toBe('awaiting_approval');
  }, 15_000);

  it('the SDLC builtin path is unchanged — the manual plan entry still holds and the auto pipeline node (not entry-position) never starts', async () => {
    const flowId = await harness.seedSdlcFlow();
    await settle();
    expect(await harness.nodeStatus(flowId, 'plan')).toBe('pending');
    expect(await harness.nodeStatus(flowId, 'pipeline')).toBe('pending');
    expect(flowEngine.transitions.records(flowId)).toHaveLength(0);
  });
});
