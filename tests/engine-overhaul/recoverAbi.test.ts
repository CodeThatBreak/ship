/**
 * The fixed `recover()` ABI (engine overhaul step 05, Invariant 4): every
 * node kind's recover() returns a `{kind:"recovered"} | {kind:"manual",
 * reason}` result and NEVER throws — a contract-violating recorded result is
 * a `manual` recovery with the violation as the reason, and the reconciler
 * pass is crash-safe per node.
 *
 * Runs against the isolated dockerized Postgres test database
 * (AGENTS.md §1 — never a demo/real DB).
 */
import { testAll, testGet, testRun } from '@/tests/helpers/rawTestDb';
import { beforeAll, describe, expect, test } from 'vitest';
import { assignTestDatabase, resetTestDatabase } from '../helpers/testDatabase';
import { FlowHarness } from '../helpers/flowHarness';

assignTestDatabase();

const { db } = await import('@/lib/db/app');
const { flowEngine } = await import('@/lib/engine/flowEngine');
const { templateStore } = await import('@/lib/engine/templates/templateStore');
const { nodeRegistry } = await import('@/lib/engine/nodes/registry');

const harness = new FlowHarness({ db, flowEngine, templateStore });

beforeAll(resetTestDatabase);

type NodeRow = import('@/lib/db/rows').NodeRow;

/** A required row: throws instead of a `!` assertion (AGENTS.md §3.4). */
const must = <T>(row: T | undefined, what: string): T => {
  if (row == null) throw new Error(`missing row: ${what}`);
  return row;
};

/** A node row recover() reads (resolved through the engine's own graph). */
const nodeRowOf = async (flowId: string, nodeKey: string): Promise<NodeRow> => {
  const row = await testGet<Record<string, unknown>>(
    `SELECT * FROM nodes WHERE flow_id=$1 AND node_key=$2`,
    flowId,
    nodeKey
  );
  if (!row) throw new Error(`no node row for ${flowId}/${nodeKey}`);
  return row as NodeRow;
};

/** Resolve the def for one of the flow's nodes through the engine's registry. */
const defOfNode = async (flowId: string, nodeKey: string) => {
  const graph = await harness.graphForFlow(flowId);
  const spec = graph?.byKey.get(nodeKey);
  if (!spec) throw new Error(`no graph node ${nodeKey} on ${flowId}`);
  return nodeRegistry.resolve(spec.defKey, nodeKey);
};

describe('recover() never throws out of the reconciler', () => {
  test('agent recover() with a contract-violating recorded result resolves to manual', async () => {
    // a declarative json-output agent node (its contract the recover re-parse enforces)
    const flowId = await harness.seedInlineFlow(
      [
        {
          key: 'triage',
          def: 'nt_st_triage',
          trigger: { type: 'manual' },
          config: {
            mode: 'plan',
            output: 'json',
            prompt: 'triage',
            output_schema: {
              type: 'object',
              required: ['severity'],
              properties: { severity: { type: 'string' } },
            },
          },
        },
      ],
      []
    );
    const ctx = await flowEngine.ctx(flowId);
    const node = await nodeRowOf(flowId, 'triage');
    const def = await defOfNode(flowId, 'triage');
    // a finished result whose text violates the agent's JSON output contract —
    // a `manual` recovery with the violation as the reason, never a throw
    await expect(
      def.recover(ctx, node, { status: 'finished', result: 'not json at all' }, 'reconcile')
    ).resolves.toMatchObject({ kind: 'manual', reason: expect.stringContaining('no JSON') });
  });

  test('decision recover() with a malformed recorded result resolves to manual', async () => {
    const flowId = await harness.seedInlineFlow(
      [
        {
          key: 'pick',
          def: 'nt_st_ship_decision',
          trigger: { type: 'manual' },
          config: {
            source: 'agent',
            question: 'pick one',
            choices: [{ label: 'fix' }, { label: 'ship' }],
          },
        },
        { key: 'fix_path', def: 'nt_st_write_doc', config: { runtime: 'shell', script: "echo '{}'" } },
        { key: 'ship_path', def: 'nt_st_write_doc', config: { runtime: 'shell', script: "echo '{}'" } },
      ],
      [
        { from: 'pick', to: 'fix_path', label: 'fix' },
        { from: 'pick', to: 'ship_path', label: 'ship' },
      ]
    );
    const ctx = await flowEngine.ctx(flowId);
    const node = await nodeRowOf(flowId, 'pick');
    const def = await defOfNode(flowId, 'pick');
    await expect(
      def.recover(ctx, node, { status: 'finished', result: 'totally unparseable' }, 'reconcile')
    ).resolves.toMatchObject({ kind: 'manual', reason: expect.any(String) });
  });

  test('review recover() resolves to the fixed ABI result (never a throw)', async () => {
    const flowId = await harness.seedSdlcFlow();
    const ctx = await flowEngine.ctx(flowId);
    const node = await nodeRowOf(flowId, 'review');
    const def = await defOfNode(flowId, 'review');
    // the ledger-backed recovery path re-runs the posting — whatever the
    // recorded state holds, the ABI result comes back (never a throw)
    await expect(def.recover(ctx, node, { status: 'finished', result: '[]' }, 'reconcile')).resolves.toMatchObject({
      kind: expect.any(String),
    });
  });

  test('review recover() with a recorded reply envelope replays the hold — waiting + input_request + the question in chat (R5)', async () => {
    const flowId = await harness.seedSdlcFlow();
    const nodeId = (
      await testGet<{ id: string }>(`SELECT id FROM nodes WHERE flow_id=$1 AND node_key='review'`, flowId)
    )?.id;
    if (!nodeId) throw new Error('fixture: no review node row');
    // the crash window: the run was claimed (running) and the agent finished
    await testRun(`UPDATE nodes SET status='running' WHERE id=$1`, nodeId);
    const ctx = await flowEngine.ctx(flowId);
    const node = await nodeRowOf(flowId, 'review');
    const def = await defOfNode(flowId, 'review');

    const QUESTION = 'which MR should I review?';
    const recovered = await def.recover(
      ctx,
      node,
      { status: 'finished', result: JSON.stringify({ reply: { message: QUESTION } }) },
      'reconcile'
    );

    expect(recovered).toEqual({ kind: 'recovered' });
    const row = must(
      await testGet<{ status: string; output: unknown }>(`SELECT status, output FROM nodes WHERE id=$1`, nodeId),
      `review node row ${nodeId}`
    );
    expect(row.status).toBe('waiting');
    expect(row.output).toBeNull();
    const artifact = await testGet<{ kind: string; content: string }>(
      `SELECT kind, content FROM artifacts WHERE node_id=$1 ORDER BY version DESC LIMIT 1`,
      nodeId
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
      nodeId
    );
    expect(lifecycle.some(e => e.message === 'Review asked the developer (recovered: reconcile)')).toBe(true);
  });
});
