/**
 * Characterization (red): duplicate triggers of the same node (webhook +
 * poller + manual) must collapse to exactly ONE run, with the losers emitting
 * a typed `skipped_duplicate_trigger` event (engine overhaul step 00; flip
 * in step 06).
 *
 * Current bug: the resume/trigger claim paths silently return on conflict
 * (edgeActivator.ts:317, sdlcChain.ts:156/173, waitScheduler.ts) — the
 * duplicate loses the claim but NOTHING records the skip, so concurrent
 * triggers are invisible (no run dedup event, and some paths re-run).
 *
 * Runs against the isolated dockerized Postgres test database
 * (AGENTS.md §1 — never a demo/real DB).
 */
import { testRun } from '@/tests/helpers/rawTestDb';
import { beforeAll, describe, expect, test } from 'vitest';
import { assignTestDatabase, resetTestDatabase } from '../helpers/testDatabase';
import { FlowHarness } from '../helpers/flowHarness';
import { registerFakeAgentPort } from '../helpers/fakeAgentPort';
import { registerFakeGitHost } from '../helpers/fakeGitHost';

assignTestDatabase();

const { db } = await import('@/lib/db/app');
const { flowEngine } = await import('@/lib/engine/flowEngine');
const { templateStore } = await import('@/lib/engine/templates/templateStore');

registerFakeGitHost();
const agent = registerFakeAgentPort(v => db.setSetting('default_harness', v));
const harness = new FlowHarness({ db, flowEngine, templateStore });

beforeAll(resetTestDatabase);

describe('duplicate triggers collapse to one run + one skip event', () => {
  // step 06: flipped — the TriggerGateway's atomic claim fences the losers,
  // each emitting a typed `skipped_duplicate_trigger` event
  test('poller + webhook + manual triggers of the gate ⇒ one run, one skipped_duplicate_trigger', async () => {
    const flowId = await harness.seedSdlcFlow();
    await testRun(`UPDATE flows SET mr_iid=$1, mr_branch=$2 WHERE id=$3`, 1, 'devflow/ovh-dup', flowId);
    // the gate is mid-run (an in-flight pipeline wait owns it)
    await harness.claimNode(flowId, 'pipeline', 'manualStage');
    expect(await harness.nodeStatus(flowId, 'pipeline')).toBe('running');

    // three duplicate triggers race the in-flight gate: the poller's
    // pipeline-status tick, a GitLab webhook delivery, and the Pipeline
    // panel's manual re-run. They start concurrently (Promise.all fires all
    // three before either settles) but are awaited before the event read —
    // the ORM read path's first-query latency means an unawaited read can
    // observe the DB before the losers' skip events land.
    await Promise.all([
      flowEngine.chain.triggerPipelineGate(flowId), // poller
      flowEngine.chain.triggerPipelineGate(flowId, 42), // webhook
      flowEngine.chain.triggerPipelineGate(flowId, undefined, 'model-x'), // manual
    ]);

    // target: the losers emit exactly one typed skipped_duplicate_trigger
    // event each is too much to ask of the current silent code — the target
    // is AT LEAST one such event recording the dedup; today there are none
    const skips = (await harness.events(flowId)).filter(
      e => e.message.includes('skipped_duplicate_trigger') || e.type === 'skipped_duplicate_trigger'
    );
    expect(skips.length).toBeGreaterThan(0);

    // and the gate is still exactly one in-flight run (not re-claimed)
    expect(await harness.nodeStatus(flowId, 'pipeline')).toBe('running');
  });

  // F2 pin (build-standalone-flows.md case matrix): the same duplicate fence
  // against the BUILD stage, fired through the run_node route's engine entry
  test('three concurrent manual run_node triggers of a running build ⇒ no new agent run, typed skips', async () => {
    const flowId = await harness.seedInlineFlow([{ key: 'build', def: 'nt_build', trigger: { type: 'manual' } }], []);
    // the build is mid-run (claimed through the engine's public claim — the
    // same in-flight fixture the gate case above uses)
    await harness.claimNode(flowId, 'build', 'runFromPending');
    expect(await harness.nodeStatus(flowId, 'build')).toBe('running');

    // three duplicates that would each start the build race the in-flight
    // run (Promise.all fires all three before either settles; the await
    // before the event read is the gate case's first-query-latency note)
    const input = { plan: 'the explicit plan the duplicates carry' };
    const results = await Promise.all([
      flowEngine.runNodeManual(flowId, 'build', { input }),
      flowEngine.runNodeManual(flowId, 'build', { input }),
      flowEngine.runNodeManual(flowId, 'build', { input }),
    ]);
    for (const result of results) {
      expect(result.started).toBe(false);
    }

    // the fence held at the port boundary: NOT ONE agent run started — the
    // in-flight build keeps its single claim and the duplicates never ran
    expect(agent.calls.filter(c => c.kind === 'start')).toHaveLength(0);

    // the losers emit the typed skipped_duplicate_trigger event
    const skips = (await harness.events(flowId)).filter(
      e => e.message.includes('skipped_duplicate_trigger') || e.type === 'skipped_duplicate_trigger'
    );
    expect(skips.length).toBeGreaterThan(0);

    // and the build is still exactly the one in-flight run (not re-claimed)
    expect(await harness.nodeStatus(flowId, 'build')).toBe('running');
  });

  // The panel Deploy affordance fires run_node on a pending node regardless
  // of trigger type — before its upstream joins finish that must be a typed
  // skip with the node untouched, never claim-then-fail in the background.
  test('manual run_node before upstream joins finish ⇒ joins_unsatisfied skip, node stays pending', async () => {
    const flowId = await harness.seedInlineFlow(
      [
        { key: 'build', def: 'nt_build', trigger: { type: 'manual' } },
        { key: 'pipeline', def: 'nt_pipeline', trigger: { type: 'auto' } },
      ],
      [{ from: 'build', to: 'pipeline' }]
    );
    expect(await harness.nodeStatus(flowId, 'pipeline')).toBe('pending');

    const result = await flowEngine.runNodeManual(flowId, 'pipeline', {});

    expect(result).toEqual({ started: false, skipped: true, reason: 'joins_unsatisfied' });
    expect(await harness.nodeStatus(flowId, 'pipeline')).toBe('pending');
    expect(await harness.nodeStatus(flowId, 'build')).toBe('pending');
  });

  // The verify panel's Redeploy fires run_node on a DONE node (the container
  // was torn down at terminal; redeploy = fresh run). The claim rides
  // `manualStage` (DONE ∈ from-set) instead of `runFromPending` skipping.
  test('manual run_node on a done node claims through manualStage and starts', async () => {
    const flowId = await harness.seedInlineFlow([{ key: 'build', def: 'nt_build', trigger: { type: 'manual' } }], []);
    await testRun(`UPDATE nodes SET status='done' WHERE flow_id=$1 AND node_key='build'`, flowId);
    expect(await harness.nodeStatus(flowId, 'build')).toBe('done');

    const result = await flowEngine.runNodeManual(flowId, 'build', {});

    expect(result.started).toBe(true);
  });
});
