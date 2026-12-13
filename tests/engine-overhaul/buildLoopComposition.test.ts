/**
 * Composition pin F1 (build-standalone-flows.md case matrix, "Composition"):
 * the SDLC loop minus the plan node walks END-TO-END on one inline template —
 *
 *   build (entry auto, the Phase-1 input_map plan fallback, approval hold)
 *     → pipeline (the gate, auto wait_for pipeline)
 *     → review (auto)
 *     → resolve (debounced comments, a long quiet window)
 *
 * with NO plan node anywhere: build done → flow-level MR → gate green →
 * review done → the resolve ARMS its comment quiet period and holds
 * `waiting` with a stamped window while the flow stays `active`. Every
 * delivered guard composes — no error event lands anywhere on the walk
 * (the F1 row's acceptance: each stage's role lookups work without the
 * missing plan kind, and the gateless throw stays gone).
 *
 * The build carries the approval hold so the walk starts deterministically:
 * the fake agent finishes a whole build inside the creation walk otherwise,
 * and the walk's own gate start would race the journaled MR creation the
 * CR-before-gate invariant orders first (a premature gate attempt fails with
 * `no merge request yet` and strands or self-heals by reset timing). With the
 * hold, the creation walk ends at `awaiting_approval` — the pipeline's join
 * is unsatisfied — and `approveNode` dispatches the same journaled sequence
 * whose `advanceFrom` starts the gate only after the MR landed (the house
 * precedent: buildGateOffAutomation's approval-door drain).
 *
 * Runs against the isolated dockerized Postgres test database
 * (AGENTS.md §1 — never a demo/real DB).
 */
import { testGet } from '@/tests/helpers/rawTestDb';
import { beforeAll, describe, expect, test } from 'vitest';
import { assignTestDatabase, resetTestDatabase } from '../helpers/testDatabase';
import { FlowHarness, until } from '../helpers/flowHarness';
import { registerFakeAgentPort } from '../helpers/fakeAgentPort';
import { registerFakeGitHost } from '../helpers/fakeGitHost';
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

// T14: this fixture seeds no plan_steps rows — the truthful report is empty
const BUILD_FENCE = 'built and pushed\n\n```json build-progress\n{"completed":[]}\n```';
/** The review's "no findings" answer — a valid `[]` completes with 0 comments. */
const REVIEW_CLEAN = '[]';
const MAPPED_PLAN = 'Plan fed by the template input_map';
/** The long quiet window the debounced resolve holds (F1: "long minutes"). */
const QUIET_MINUTES = 60;

const flowRow = async (flowId: string): Promise<{ status: string; mrIid: number | null; mrUrl: string | null }> => {
  const row = await testGet<{ status: string; mrIid: number | null; mrUrl: string | null }>(
    `SELECT status, mr_iid AS "mrIid", mr_url AS "mrUrl" FROM flows WHERE id=$1`,
    flowId
  );
  if (!row) throw new Error('fixture: no flow row');
  return row;
};

const mrIidOf = async (flowId: string): Promise<number | null> => (await flowRow(flowId)).mrIid;

const createCallCount = (): number => gitHost.calls.filter(c => c.kind === 'createChangeRequest').length;

/** The wait_until the resolve's armed wait stamped on the node row (epoch ms). */
const resolveWaitUntil = async (flowId: string): Promise<number | null> => {
  const row = await testGet<{ waitUntil: Date | null }>(
    `SELECT wait_until AS "waitUntil" FROM nodes WHERE flow_id=$1 AND node_key='resolve'`,
    flowId
  );
  return row?.waitUntil instanceof Date ? row.waitUntil.getTime() : null;
};

const errorEvents = async (flowId: string): Promise<{ type: string; message: string }[]> =>
  (await harness.events(flowId)).filter(e => e.type === 'error');

describe('F1: the SDLC loop minus the plan node walks end-to-end', () => {
  test('build (input_map plan) → gate green → review → the resolve arms its quiet window', async () => {
    // both outcomes queued up front — the walk consumes them in stage order
    // (the build on the approval release, the review when the gate's advance
    // activates it); nothing else in this template starts an agent
    agent.pushRun({ status: 'finished', result: BUILD_FENCE });
    agent.pushRun({ status: 'finished', result: REVIEW_CLEAN });

    const flowId = await harness.seedInlineFlow(
      [
        {
          key: 'build',
          def: 'nt_build',
          trigger: { type: 'auto', wait_for_approval: true },
          inputMap: { plan: `"${MAPPED_PLAN}"` },
        },
        { key: 'pipeline', def: 'nt_pipeline', trigger: { type: 'auto', wait_for: 'pipeline' } },
        { key: 'review', def: 'nt_review', trigger: { type: 'auto' } },
        {
          key: 'resolve',
          def: 'nt_resolve',
          trigger: { type: 'debounced', minutes: QUIET_MINUTES, wait_for: 'comments' },
        },
      ],
      [
        { from: 'build', to: 'pipeline' },
        { from: 'pipeline', to: 'review' },
        { from: 'review', to: 'resolve' },
      ]
    );

    // the entry-position auto build materialized from the mapped plan (no
    // plan node, no plan artifact anywhere) and holds at its approval door —
    // the creation walk stopped there (the pipeline's join is unsatisfied)
    await until(
      async () => (await harness.nodeStatus(flowId, 'build')) === NODE_STATUS.AWAITING_APPROVAL,
      'the map-fed entry build to hold awaiting_approval',
      15_000
    );
    expect(await harness.nodeStatus(flowId, 'pipeline')).toBe(NODE_STATUS.PENDING);

    // the approval door dispatches the journaled mr_create sequence; the
    // build → gate edge advances only after the MR landed (CR-before-gate)
    await flowEngine.approvals.approveNode(flowId, 'build');
    await until(
      async () => (await harness.nodeStatus(flowId, 'build')) === NODE_STATUS.APPROVED,
      'the approved build to hold approved'
    );
    await until(() => createCallCount() > 0, 'the MR creation on the fake host', 10_000);
    await until(
      async () => (await mrIidOf(flowId)) != null && (await flowRow(flowId)).mrUrl != null,
      'the flow MR row (mr_iid + mr_url) to persist'
    );

    await until(
      async () => (await harness.nodeStatus(flowId, 'pipeline')) !== NODE_STATUS.PENDING,
      'the gate to start after the MR landed'
    );

    // settle the gate's wait loop so the test ends without a live poller
    const mrIid = await mrIidOf(flowId);
    if (mrIid == null) throw new Error('expected a persisted MR');
    gitHost.setHeadPipeline(mrIid, 'success');
    await until(
      async () => (await harness.nodeStatus(flowId, 'pipeline')) === NODE_STATUS.DONE,
      'the gate to go green',
      45_000
    );
    const pipelineOutput = await harness.nodeOutput(flowId, 'pipeline');
    expect(pipelineOutput?.status).toBe('success');

    // the gate's advance activated the review — the queued run finishes it
    // with the clean no-findings answer
    await until(
      async () => (await harness.nodeStatus(flowId, 'review')) === NODE_STATUS.DONE,
      'the review to finish done',
      15_000
    );
    const reviewOutput = await harness.nodeOutput(flowId, 'review');
    expect(reviewOutput?.comments).toBe(0);

    // the review → resolve edge activated a DEBOUNCED node: the resolve never
    // ran — it holds `waiting` on the stamped quiet window (long minutes, so
    // no in-test sweep could fire it either)
    await until(
      async () => (await harness.nodeStatus(flowId, 'resolve')) === NODE_STATUS.WAITING,
      'the resolve to arm its comment quiet period'
    );
    const armedAt = await resolveWaitUntil(flowId);
    if (armedAt == null) throw new Error('expected a stamped wait_until on the resolve');
    const minutesAhead = (armedAt - Date.now()) / 60_000;
    expect(minutesAhead).toBeGreaterThan(QUIET_MINUTES - 5);
    expect(minutesAhead).toBeLessThanOrEqual(QUIET_MINUTES);

    // the loop posture: the flow is still active and NOTHING errored on the
    // whole walk (each stage's guard composed — the F1 acceptance)
    expect((await flowRow(flowId)).status).toBe('active');
    expect(await harness.nodeStatus(flowId, 'build')).toBe(NODE_STATUS.APPROVED);
    expect(await errorEvents(flowId)).toEqual([]);
    expectTransitionsDeclared(flowEngine.transitions, flowId);
  }, 60_000);
});
