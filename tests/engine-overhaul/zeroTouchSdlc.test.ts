/**
 * The zero-touch SDLC chain (node-trigger-approval-split plan §9): Start
 * auto/off → Plan auto/off → Build auto/off → automatic MR creation →
 * Pipeline auto/off → Review auto/off → Resolve debounced/off — the FULL
 * chain on the fake ports with NO human action anywhere: no Run, no Approve,
 * no chat turn. The plan auto-starts on the trigger-materialized prompt
 * (`PlanTriggerPlanner`), the plan finalizer marks the artifact approved and
 * hands off to the build, the build's MR creation dispatches through the
 * registered afterSuccess effect, the gate sees a green head pipeline, the
 * review posts its comments, and the debounced resolve fires from the
 * comment webhook's quiet period.
 *
 * Covered here (plan §9 + the §11 Plan/Build item):
 *  - the whole chain completes unattended and every transition is declared;
 *  - "Plan approval off marks the artifact approved and starts Build
 *    automatically" — the plan rests `done` (never awaiting_approval), the
 *    plan ARTIFACT lands `approved` via the finalizer, and the build runs
 *    with no approval click;
 *  - chat refinement of the already-successful plan does not re-advance
 *    downstream nor re-enqueue MR creation (the wasSuccess guard).
 *
 * The fake git host's CR list is global by branch name — each flow here
 * names its own branch (the branch namer keys on the flow id), so no test
 * adopts an earlier test's MR.
 *
 * Runs against the isolated dockerized Postgres test database
 * (AGENTS.md §1 — never a demo/real DB).
 */
import type { HostComment } from '@/lib/engine/ports/gitHost';
import { beforeAll, describe, expect, test } from 'vitest';
import { testAll, testGet, testRun } from '@/tests/helpers/rawTestDb';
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

const agent = registerFakeAgentPort(v => db.setSetting('default_harness', v));
const gitHost = registerFakeGitHost();
const harness = new FlowHarness({ db, flowEngine, templateStore });

beforeAll(resetTestDatabase);

const PLAN_TURN = JSON.stringify({
  reply: 'Planned in two steps.',
  plan: {
    markdown: '# Plan\n\n1. First\n2. Second',
    steps: [
      { id: 's1', title: 'First', detail: 'd1', files: ['a.ts'] },
      { id: 's2', title: 'Second', detail: 'd2', files: ['b.ts'] },
    ],
  },
});

const BUILD_FENCE = 'built and pushed\n\n```json build-progress\n{"completed":["s1","s2"]}\n```';

const REVIEW_COMMENTS = JSON.stringify([{ file: 'a.ts', line: 3, body: 'nit: rename this' }]);

/** The resolve agent's answer to the review comment — one decision per open
 *  comment id (the contract's coverage rule). */
const resolveResponse = (commentId: string): string =>
  JSON.stringify({
    summary: 'addressed the review comment',
    codeChanged: false,
    decisions: [{ id: commentId, action: 'answered', reply: 'Renamed — see the MR.', resolve: true }],
  });

/**
 * The §9 chain: Start auto/off → Plan auto/off → Build auto/off → Pipeline
 * (auto, wait_for pipeline — the built-in gate) → Review auto/off → Resolve
 * debounced/off. No `wait_for_approval` anywhere, no manual triggers.
 */
const seedZeroTouchFlow = (): Promise<string> =>
  harness.seedInlineFlow(
    [
      { key: 'start', def: 'nt_start', trigger: { type: 'auto' }, config: { contract: [] } },
      { key: 'plan', def: 'nt_plan', trigger: { type: 'auto' } },
      { key: 'build', def: 'nt_build', trigger: { type: 'auto' } },
      // watch-mode budget: the gate observes and polls, never fixes
      {
        key: 'pipeline',
        def: 'nt_pipeline',
        trigger: { type: 'auto', wait_for: 'pipeline' },
        config: { max_fix_attempts: 0, poll_interval_sec: 1 },
      },
      { key: 'review', def: 'nt_review', trigger: { type: 'auto' } },
      { key: 'resolve', def: 'nt_resolve', trigger: { type: 'debounced', minutes: 0, wait_for: 'comments' } },
    ],
    [
      { from: 'start', to: 'plan' },
      { from: 'plan', to: 'build' },
      { from: 'build', to: 'pipeline' },
      { from: 'pipeline', to: 'review' },
      { from: 'review', to: 'resolve' },
    ]
  );

const flowMrIid = async (flowId: string): Promise<number | null> =>
  (await testGet<{ mrIid: number | null }>(`SELECT mr_iid AS "mrIid" FROM flows WHERE id=$1`, flowId))?.mrIid ?? null;

const createCallCount = (host: FakeGitHost): number => host.calls.filter(c => c.kind === 'createChangeRequest').length;
const hostComment = (id: string): HostComment => ({
  id,
  threadId: `thread_${id}`,
  body: 'please rename this',
  author: 'reviewer',
  resolvable: true,
  resolved: false,
  system: false,
  createdAt: new Date().toISOString(),
});

describe('zero-touch SDLC (node-trigger-approval-split plan §9)', () => {
  test('Start auto → Plan auto → Build auto → MR → gate → review → debounced resolve, no human action', async () => {
    // the whole chain is automatic, so the runs are scripted IN CHAIN ORDER
    // up front — the plan turn (the sticky tail also covers the plan
    // contract's one bounded self-heal), the build run, the review run. The
    // resolve run is scripted later (its decisions need the ingested
    // comment's id). Nothing below runs a manual entry, an approve, or a
    // chat send — that is the point of the test.
    agent.pushRun({ status: 'finished', result: PLAN_TURN });
    agent.pushRun({ status: 'finished', result: BUILD_FENCE });
    agent.pushRun({ status: 'finished', result: REVIEW_COMMENTS });

    const flowId = await seedZeroTouchFlow();

    // PLAN auto/off: the auto start materialized the prompt from the flow's
    // task context and ran it; the gate-off plan rests `done`, never held
    await until(
      async () => (await harness.nodeStatus(flowId, 'plan')) === NODE_STATUS.DONE,
      'the auto-start plan to finish done',
      15_000
    );
    expect(await harness.nodeStatus(flowId, 'start')).toBe(NODE_STATUS.DONE);
    expect(await harness.nodeStatus(flowId, 'plan')).toBe(NODE_STATUS.DONE);
    const firstPrompt = agent.prompts()[0];
    if (firstPrompt == null) throw new Error('expected the plan auto start to run an agent');
    // the materialized prompt carried the task/repo context (the ticket block)
    expect(firstPrompt).toContain('overhaul harness task');

    // §11: the plan artifact landed approved via the finalizer…
    await until(
      async () => {
        const art = await testGet<{ status: string }>(
          `SELECT status FROM artifacts WHERE flow_id=$1 AND kind='plan' ORDER BY created_at DESC LIMIT 1`,
          flowId
        );
        return art?.status === 'approved';
      },
      'the plan artifact to be marked approved by the finalizer',
      10_000
    );

    // …and the handoff to Build happened with NO approval click
    await until(
      async () => (await harness.nodeStatus(flowId, 'build')) === NODE_STATUS.DONE,
      'the gate-off build to run and finish done automatically',
      15_000
    );

    // automatic MR creation (the build's afterSuccess effect) lands through
    // the fake host and persists on the flow
    const createsBefore = createCallCount(gitHost);
    await until(() => createCallCount(gitHost) === createsBefore + 1, 'the automatic MR creation', 10_000);
    await until(async () => (await flowMrIid(flowId)) != null, 'the flow MR row to persist');
    const mrIid = await flowMrIid(flowId);
    if (mrIid == null) throw new Error('expected a persisted MR');

    // the build → gate edge advanced only after the MR landed (the
    // CR-before-gate invariant on the automatic path): the gate is in its
    // wait loop — turn the MR's head pipeline green
    await until(
      async () => (await harness.nodeStatus(flowId, 'pipeline')) === NODE_STATUS.RUNNING,
      'the gate to start after the MR landed',
      15_000
    );
    gitHost.setHeadPipeline(mrIid, 'success');
    await until(
      async () => (await harness.nodeStatus(flowId, 'pipeline')) === NODE_STATUS.DONE,
      'the gate to go green',
      45_000
    );

    // review auto/off: posts its inline comments on the MR and finishes
    await until(
      async () => (await harness.nodeStatus(flowId, 'review')) === NODE_STATUS.DONE,
      'the review to run and finish done',
      15_000
    );
    expect(gitHost.calls.some(c => c.kind === 'createInlineComment')).toBe(true);

    // the review's comment arrives as the host's cr_comment webhook: the
    // engine ingests it (an open comment row) and re-arms the resolve's
    // quiet window — still no human action
    const commentId = 'gl_ztouch_resolve';
    await flowEngine.handleHostEvent({
      kind: 'cr_comment',
      projectId: 1,
      projectUrl: harness.repoUrl,
      crNumber: mrIid,
      comment: hostComment(commentId),
    });

    // the debounced resolve (minutes: 0) fires from the sweep once the
    // comment is open and the chain is quiet
    agent.pushRun({ status: 'finished', result: resolveResponse(commentId) });
    await testRun(
      `UPDATE nodes SET wait_until = now() - interval '1 minute' WHERE flow_id=$1 AND node_key='resolve'`,
      flowId
    );
    await flowEngine.waitsStore.sweepDueWaits(flowId);
    await until(
      () => gitHost.calls.some(c => c.kind === 'resolveComment'),
      'the resolve to run and close the thread on the host',
      15_000
    );
    await until(
      async () => {
        const art = await testGet<{ id: string }>(
          `SELECT id FROM artifacts WHERE flow_id=$1 AND kind='resolve'`,
          flowId
        );
        return art != null;
      },
      'the resolve artifact to persist',
      10_000
    );

    // the end state: every stage terminal — except the debounced-comments
    // resolve, whose standing-listener contract re-arms its quiet window
    // after a done cycle (resolve-external-branch.md B5) and rests `waiting`
    expect(await harness.nodeStatus(flowId, 'start')).toBe(NODE_STATUS.DONE);
    expect(await harness.nodeStatus(flowId, 'plan')).toBe(NODE_STATUS.DONE);
    expect(await harness.nodeStatus(flowId, 'build')).toBe(NODE_STATUS.DONE);
    expect(await harness.nodeStatus(flowId, 'pipeline')).toBe(NODE_STATUS.DONE);
    expect(await harness.nodeStatus(flowId, 'review')).toBe(NODE_STATUS.DONE);
    await until(
      async () => (await harness.nodeStatus(flowId, 'resolve')) === NODE_STATUS.WAITING,
      'the resolved resolve to re-arm as the standing listener'
    );

    // every status change this chain drove resolves against the declared
    // transition table (the in-memory log assert)
    expectTransitionsDeclared(flowEngine.transitions, flowId);
  }, 90_000);

  test('chat refinement of the successful plan does not re-advance downstream (the wasSuccess guard)', async () => {
    agent.pushRun({ status: 'finished', result: PLAN_TURN });
    agent.pushRun({ status: 'finished', result: BUILD_FENCE });
    const flowId = await seedZeroTouchFlow();

    // the unattended prefix: plan done (gate off) → build done → MR
    await until(
      async () => (await harness.nodeStatus(flowId, 'build')) === NODE_STATUS.DONE,
      'the auto chain to reach the done build',
      15_000
    );
    agent.drainQueue();
    await until(async () => (await flowMrIid(flowId)) != null, 'the automatic MR to land', 10_000);
    const createsBefore = createCallCount(gitHost);
    const buildDone = await harness.nodeStatus(flowId, 'build');

    // a refine turn on the already-successful plan: done → done, publishing
    // a new plan version — but the wasSuccess guard must not dispatch the
    // post-terminal again (no re-finalization, no edge re-advance)
    agent.pushRun({ status: 'finished', result: PLAN_TURN });
    flowEngine.chats.sendChat(flowId, 'plan', 'tighten step 2');
    await until(
      async () =>
        (await testAll<{ id: string }>(`SELECT id FROM messages WHERE flow_id=$1 AND role='assistant'`, flowId))
          .length >= 1,
      'the refine turn to answer',
      15_000
    );

    expect(await harness.nodeStatus(flowId, 'plan')).toBe(NODE_STATUS.DONE);
    expect(await harness.nodeStatus(flowId, 'build')).toBe(buildDone);
    // no second MR intent: no re-enqueued job, no new host creation
    expect(createCallCount(gitHost)).toBe(createsBefore);
    const mrJobs = await testAll<{ kind: string }>(
      `SELECT kind FROM jobs WHERE flow_id=$1 AND kind='mr_create'`,
      flowId
    );
    expect(mrJobs).toHaveLength(1);
    // downstream untouched: the gate is still in its wait loop, review pending
    expect(await harness.nodeStatus(flowId, 'review')).toBe(NODE_STATUS.PENDING);

    // settle the gate's wait loop so the test ends without a live poller
    await flowEngine.cancelNode(flowId, 'pipeline');
    await until(
      async () => (await harness.nodeStatus(flowId, 'pipeline')) !== NODE_STATUS.RUNNING,
      'the gate loop to exit after the cancel',
      10_000
    );
    expectTransitionsDeclared(flowEngine.transitions, flowId);
  }, 60_000);
});
