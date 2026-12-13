import { testAll, testGet, testRun } from '@/tests/helpers/rawTestDb';
import { beforeAll, describe, expect, it } from 'vitest';

import { assignTestDatabase, resetTestDatabase } from '../../../../../tests/helpers/testDatabase';

assignTestDatabase();

beforeAll(resetTestDatabase);
const { DecisionTemplateNode } = await import('./decisionNode');
const { ConflictError } = await import('../../../../errors');
import type { FlowCtx } from '../../shared/runContext/types/flowContext';

const now = () => new Date().toISOString();

/** The catalog def: manual source, two branches, NO pass mappings. */
const CATALOG = {
  id: 'nt_dec_contract',
  name: 'Decide',
  description: null,
  config: { source: 'manual', choices: [{ label: 'a' }, { label: 'b' }] },
};

async function seedDecision(
  index: number,
  status: string,
  config: Record<string, unknown>
): Promise<{ flowId: string; nodeId: string; nodeKey: string; ctx: FlowCtx }> {
  const taskId = `task_dec_contract_${index}`;
  const flowId = `flw_dec_contract_${index}`;
  const nodeId = `node_dec_contract_${index}`;
  const nodeKey = `decide_contract_${index}`;
  await testRun(
    `INSERT INTO tasks (id, type, key, summary, status, issue_type, priority) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
    taskId,
    'generic',
    `DEC-${index}`,
    'decision contract',
    'open',
    'story',
    'P2'
  );
  await testRun(
    `INSERT INTO flows (id, task_id, name, status, created_at, updated_at) VALUES ($1,$2,$3,$4,$5,$6)`,
    flowId,
    taskId,
    'decision contract',
    'active',
    now(),
    now()
  );
  await testRun(
    `INSERT INTO nodes (id, flow_id, node_key, type, status, config, created_at, updated_at)
     VALUES ($1,$2,$3,'decision',$4,$5::jsonb,$6,$7)`,
    nodeId,
    flowId,
    nodeKey,
    status,
    JSON.stringify(config),
    now(),
    now()
  );
  const ctx = {
    flow: {
      id: flowId,
      taskId,
      name: 'decision contract',
      status: 'active',
      executionMode: 'cloud',
      createdAt: now(),
      updatedAt: now(),
    },
    task: {
      id: taskId,
      type: 'generic',
      key: `DEC-${index}`,
      summary: 'decision contract',
      fields: {},
      status: 'open',
      issueType: 'task',
      priority: 'P2',
    },
    repo: null,
  } as unknown as FlowCtx;
  return { flowId, nodeId, nodeKey, ctx };
}

const INSTANCE_CONFIG = {
  source: 'manual',
  choices: [{ label: 'a' }, { label: 'b' }],
  pass: { ticket: 'task.key' },
};

describe('DecisionTemplateNode — run-scoped output contract (T21)', () => {
  it('a manual run publishes instance pass fields the catalog def never declared', async () => {
    const seeded = await seedDecision(1, 'running', INSTANCE_CONFIG);
    const node = new DecisionTemplateNode(CATALOG, seeded.nodeKey);

    const outcome = await node.run(seeded.ctx, {}, INSTANCE_CONFIG);

    expect(outcome.status).toBe('awaiting_approval');
    expect(outcome.output).toMatchObject({ chosen: [], ticket: 'DEC-1' });
  });

  it('a manual pick records instance pass fields beside chosen/rationale', async () => {
    const seeded = await seedDecision(2, 'awaiting_approval', INSTANCE_CONFIG);
    const node = new DecisionTemplateNode(CATALOG, seeded.nodeKey);
    // the mapped row (camelCase) — a raw SELECT * is snake_case
    const nodeRow = await node.node(seeded.ctx);

    await node.applyChoice(nodeRow, seeded.flowId, ['a'], 'ship it', seeded.ctx);

    const after = await testGet<{ status: string; output: unknown }>(
      `SELECT status, output FROM nodes WHERE id=$1`,
      seeded.nodeId
    );
    const output = (typeof after?.output === 'string' ? JSON.parse(after.output) : after?.output) as {
      chosen?: string[];
      rationale?: string;
      ticket?: string;
    };
    expect(after?.status).toBe('approved');
    expect(output).toMatchObject({ chosen: ['a'], rationale: 'ship it', ticket: 'DEC-2' });
  });

  it('a lost chooseBranch race throws ConflictError and emits no "branch chosen" event (T21)', async () => {
    const seeded = await seedDecision(3, 'running', INSTANCE_CONFIG);
    const node = new DecisionTemplateNode(CATALOG, seeded.nodeKey);
    const nodeRow = await node.node(seeded.ctx);

    await expect(node.applyChoice(nodeRow, seeded.flowId, ['a'], 'ship it', seeded.ctx)).rejects.toThrow(
      ConflictError
    );

    const after = await testGet<{ status: string }>(`SELECT status FROM nodes WHERE id=$1`, seeded.nodeId);
    expect(after?.status).toBe('running');
    const events = await testAll<{ message: string }>(`SELECT message FROM events WHERE node_id=$1`, seeded.nodeId);
    expect(events.some(e => e.message.includes('branch chosen'))).toBe(false);
  });
});
