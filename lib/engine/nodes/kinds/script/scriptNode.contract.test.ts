import { testRun } from '@/tests/helpers/rawTestDb';
import { beforeAll, describe, expect, it } from 'vitest';

import { assignTestDatabase, resetTestDatabase } from '../../../../../tests/helpers/testDatabase';

assignTestDatabase();

beforeAll(resetTestDatabase);
const { ScriptTemplateNode } = await import('./scriptNode');
import type { FlowCtx } from '../../shared/runContext/types/flowContext';

const now = () => new Date().toISOString();

/** The catalog def declares a schema requiring `catalog_only`. */
const CATALOG = {
  id: 'nt_script_contract',
  name: 'Script',
  description: null,
  config: {
    runtime: 'shell',
    cwd: 'repo',
    output_schema: {
      type: 'object',
      properties: { catalog_only: { type: 'string' } },
      required: ['catalog_only'],
    },
  },
};

const INSTANCE_SCHEMA = {
  type: 'object',
  properties: { total: { type: 'number' } },
  required: ['total'],
};

async function seedScriptNode(
  index: number
): Promise<{ flowId: string; nodeId: string; ctx: FlowCtx; nodeKey: string }> {
  const taskId = `task_script_contract_${index}`;
  const flowId = `flw_script_contract_${index}`;
  const nodeId = `node_script_contract_${index}`;
  const nodeKey = `script_contract_${index}`;
  await testRun(
    `INSERT INTO tasks (id, type, key, summary, status, issue_type, priority) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
    taskId,
    'generic',
    `SCR-${index}`,
    'script contract',
    'open',
    'story',
    'P2'
  );
  await testRun(
    `INSERT INTO flows (id, task_id, name, status, created_at, updated_at) VALUES ($1,$2,$3,$4,$5,$6)`,
    flowId,
    taskId,
    'script contract',
    'active',
    now(),
    now()
  );
  await testRun(
    `INSERT INTO nodes (id, flow_id, node_key, type, status, created_at, updated_at) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
    nodeId,
    flowId,
    nodeKey,
    'script',
    'running',
    now(),
    now()
  );
  const ctx = {
    flow: {
      id: flowId,
      taskId,
      name: 'script contract',
      status: 'active',
      executionMode: 'cloud',
      createdAt: now(),
      updatedAt: now(),
    },
    task: {
      id: taskId,
      type: 'generic',
      key: `SCR-${index}`,
      summary: 'script contract',
      fields: {},
      status: 'open',
      issueType: 'task',
      priority: 'P2',
    },
    repo: { localPath: process.cwd(), cloudUrl: null },
  } as unknown as FlowCtx;
  return { flowId, nodeId, ctx, nodeKey };
}

describe('ScriptTemplateNode — run-scoped output contract (T21)', () => {
  it("an instance output_schema governs validation (catalog requires a different field)", async () => {
    const seeded = await seedScriptNode(1);
    const node = new ScriptTemplateNode(CATALOG, seeded.nodeKey);

    const outcome = await node.run(
      seeded.ctx,
      {},
      {
        runtime: 'shell',
        cwd: 'repo',
        script: `printf '%s' '{"total":7}' > "$DEVFLOW_OUTPUT"`,
        output_schema: INSTANCE_SCHEMA,
      }
    );

    expect(outcome.status).toBe('done');
    expect(outcome.output).toEqual({ total: 7 });
  });

  it('output violating the instance output_schema fails the node', async () => {
    const seeded = await seedScriptNode(2);
    const node = new ScriptTemplateNode(CATALOG, seeded.nodeKey);

    const outcome = await node.run(
      seeded.ctx,
      {},
      {
        runtime: 'shell',
        cwd: 'repo',
        script: `printf '%s' '{"wrong":true}' > "$DEVFLOW_OUTPUT"`,
        output_schema: INSTANCE_SCHEMA,
      }
    );

    expect(outcome.status).toBe('failed');
  });
});
