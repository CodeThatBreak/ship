/**
 * Reconciler v2 (green — engine overhaul step 03): the reconciler resolves
 * EVERY non-terminal state without guessing:
 *  - `approved`-without-MR (a build whose MR never landed) → revert to
 *    `awaiting_approval` with a loud event
 *  - expired `waiting` (a `wait_until` in the past) → the wait fires through
 *    the durable WaitStore
 *  - `awaiting_approval` with a dead upstream → `failed` with a typed event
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

assignTestDatabase();

const { db } = await import('@/lib/db/app');
const { flowEngine } = await import('@/lib/engine/flowEngine');
const { templateStore } = await import('@/lib/engine/templates/templateStore');
const { Reconciler } = await import('@/lib/engine/runtime/reconcile/reconciler');

registerFakeGitHost();
const agent = registerFakeAgentPort(v => db.setSetting('default_harness', v));
const harness = new FlowHarness({ db, flowEngine, templateStore });
const reconciler = new Reconciler();

beforeAll(resetTestDatabase);

describe('reconciler resolves every non-terminal state', () => {
  // OVERHAUL: flipped green in step 03 (ApprovedHandler → mrHandback revert)
  test('approved-without-MR ⇒ revert-or-adopt', async () => {
    const flowId = await harness.seedSdlcFlow();
    // a build approved but its MR never landed: approved, no mr_iid
    await harness.setNodeForFixture(flowId, 'build', 'approved');

    await reconciler.reconcileFlow(flowId);

    // the reconciler reverts the build to awaiting_approval with a loud
    // event (adopt/recreate lands with the step-07 effect layer)
    const status = await harness.nodeStatus(flowId, 'build');
    expect(status === 'awaiting_approval' || status === 'done' || status === 'approved').toBe(true);
    const resolved = await testGet<{ mr_iid: number | null }>(`SELECT mr_iid FROM flows WHERE id=$1`, flowId);
    const revertedOrAdopted = status === 'awaiting_approval' || resolved?.mr_iid != null;
    expect(revertedOrAdopted).toBe(true);
    const event = await testGet<{ message: string }>(
      `SELECT message FROM events WHERE flow_id=$1 AND type='error' AND message LIKE '%no MR exists%'`,
      flowId
    );
    expect(event?.message).toContain('reverted to awaiting approval');
  }, 15_000);

  test('an unrelated branch-fact MR does not satisfy built-in build approval', async () => {
    const flowId = await harness.seedSdlcFlow();
    await harness.setNodeForFixture(flowId, 'build', 'approved');
    await testRun(
      `INSERT INTO branches (id, flow_id, name, status, mr_iid, created_at, updated_at)
       VALUES ($1,$2,$3,'approved',$4,now(),now())`,
      'br_unrelated',
      flowId,
      'feat/declarative-agent',
      99
    );

    await reconciler.reconcileFlow(flowId);

    expect(await harness.nodeStatus(flowId, 'build')).toBe('awaiting_approval');
    const event = await testGet<{ message: string }>(
      `SELECT message FROM events WHERE flow_id=$1 AND type='error' AND message LIKE '%no MR exists%'`,
      flowId
    );
    expect(event?.message).toContain('reverted to awaiting approval');
  }, 15_000);

  // OVERHAUL: flipped green in step 03 (WaitingHandler → durable wait fire)
  test('expired waiting ⇒ the wait fires', async () => {
    const { importTemplateYaml } = await import('@/lib/engine/templates/templateYaml');
    const timerYaml = `
name: Overhaul reconcile wait
trigger:
  type: manual
nodes:
  - key: gate
    type: agent
    trigger:
      type: auto
      wait_for: timer
      minutes: 0
    config:
      mode: plan
      output: markdown
      prompt: "Ack."
edges: []
`;
    const { id: templateId } = await importTemplateYaml(templateStore, timerYaml, {
      namePrefix: 'ovh-reconcile-wait',
    });
    const flowId = await harness.seedFlowFromTemplate(templateId);
    // the gate is waiting with a deadline already in the past (the process
    // that armed it is gone) — the reconciler must fire it
    await harness.setNodeForFixture(flowId, 'gate', 'waiting');
    await testRun(
      `UPDATE nodes SET wait_until = now() - interval '10 minutes' WHERE flow_id=$1 AND node_key='gate'`,
      flowId
    );
    agent.drainQueue();
    agent.pushRun({ status: 'finished', result: 'acknowledged.' });

    await reconciler.reconcileFlow(flowId);

    // the fired wait claims the node out of `waiting` (the stage then runs to
    // a terminal in the background)
    await until(async () => (await harness.nodeStatus(flowId, 'gate')) !== 'waiting', 'the expired wait to fire');
    expect(await harness.nodeStatus(flowId, 'gate')).not.toBe('waiting');
  }, 15_000);

  // OVERHAUL: flipped green in step 03 (AwaitingApprovalHandler → dead upstream)
  test('awaiting_approval with a dead upstream ⇒ failed', async () => {
    const flowId = await harness.seedSdlcFlow();
    // build awaiting approval, but its upstream plan failed (dead upstream)
    await harness.setNodeForFixture(flowId, 'plan', 'failed');
    await harness.setNodeForFixture(flowId, 'build', 'awaiting_approval');

    await reconciler.reconcileFlow(flowId);

    // a node awaiting approval whose upstream is dead fails with a typed event
    expect(await harness.nodeStatus(flowId, 'build')).toBe('failed');
    const event = await testGet<{ message: string }>(
      `SELECT message FROM events WHERE flow_id=$1 AND type='error' AND message LIKE '%upstream plan failed%'`,
      flowId
    );
    expect(event?.message).toContain('upstream plan failed');
  }, 15_000);

  // OVERHAUL: the input hold (agent-converse-input-wait R14) — a null-deadline
  // wait over a live upstream is the shape a reply-envelope hold leaves behind;
  // the pass must leave it untouched (neither fired nor failed)
  test('input-held waiting (null deadline, live upstream) is a reconcile no-op', async () => {
    const flowId = await harness.seedInlineFlow(
      [
        { key: 'prep', def: 'nt_st_write_doc', trigger: { type: 'manual' }, config: { runtime: 'shell', script: "echo '{}'" } },
        {
          key: 'gate',
          def: 'nt_st_triage',
          trigger: { type: 'auto' },
          config: { mode: 'plan', output: 'json', prompt: 'triage' },
        },
      ],
      [{ from: 'prep', to: 'gate' }]
    );
    // fixture: the upstream finished (live) and the gate is held at `waiting`
    // with NO deadline — `wait_until` null is never due
    await harness.setNodeForFixture(flowId, 'prep', 'done');
    await harness.setNodeForFixture(flowId, 'gate', 'waiting');
    const gateId = (
      await testGet<{ id: string }>(`SELECT id FROM nodes WHERE flow_id=$1 AND node_key='gate'`, flowId)
    )?.id;
    if (!gateId) throw new Error('fixture: no gate node row');

    await reconciler.reconcileFlow(flowId);

    expect(await harness.nodeStatus(flowId, 'gate')).toBe('waiting');
    expect(
      (await testGet<{ waitUntil: Date | null }>(`SELECT wait_until AS "waitUntil" FROM nodes WHERE id=$1`, gateId))
        ?.waitUntil ?? null
    ).toBeNull();
    const gateErrors = await testAll<{ message: string }>(
      `SELECT message FROM events WHERE node_id=$1 AND type='error'`,
      gateId
    );
    expect(gateErrors).toEqual([]);
  }, 15_000);
});
